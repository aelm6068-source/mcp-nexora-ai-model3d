import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { emptyMetrics, getViewportMetrics, updateViewportMetrics, type ViewportMetrics } from "./renderer-metrics";

let activeViewport: DesignViewport | null = null;

function readCssColor(host: HTMLElement, property: string, fallback: string): THREE.Color {
  const value = getComputedStyle(host).getPropertyValue(property).trim();
  try {
    return new THREE.Color(value || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

class DesignViewport {
  private canvas: HTMLCanvasElement | null = null;
  private host: HTMLElement | null = null;
  private status: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private grid: THREE.GridHelper | null = null;
  private composer: EffectComposer | null = null;
  private fxaaPass: ShaderPass | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private renderScheduled = false;
  private lastRenderAt = 0;
  private fpsResetTimer: number | null = null;
  private contextLost = false;
  private hasMsaa = false;
  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.showStatus(this.localized("فُقد اتصال عرض WebGL. انتظر استعادة الرسم.", "WebGL context lost. Waiting for rendering to recover."));
  };
  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.resize();
    this.showStatus(this.localized("تمت استعادة العارض.", "The 3D viewer has recovered."));
    window.setTimeout(() => {
      if (!this.contextLost) this.showStatus("");
    }, 1800);
    this.scheduleRender();
  };

  mount(host: HTMLElement): void {
    const nextStatus = host.parentElement?.querySelector<HTMLElement>(".viewport-status") ?? null;
    if (this.host !== host) {
      this.resizeObserver?.disconnect();
      this.host = host;
      this.status = nextStatus;
      if (!this.renderer && !this.initialize()) return;
      if (this.canvas && !host.contains(this.canvas)) host.append(this.canvas);
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(host);
    } else {
      this.status = nextStatus;
    }
    this.applyTheme(host);
    this.resize();
    this.scheduleRender();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls?.dispose();
    this.controls = null;
    if (this.canvas) {
      this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
      this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
      this.canvas.remove();
    }
    this.composer?.dispose();
    this.composer = null;
    this.fxaaPass = null;
    this.grid?.geometry.dispose();
    if (Array.isArray(this.grid?.material)) this.grid.material.forEach((material) => material.dispose());
    else this.grid?.material.dispose();
    this.grid = null;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.canvas = null;
    this.host = null;
    this.status = null;
    this.lastRenderAt = 0;
    this.contextLost = false;
    if (this.fpsResetTimer !== null) window.clearTimeout(this.fpsResetTimer);
    this.fpsResetTimer = null;
    updateViewportMetrics({ ...emptyMetrics });
  }

  private initialize(): boolean {
    const host = this.host;
    if (!host) return false;
    const canvas = document.createElement("canvas");
    canvas.className = "nexora-renderer-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", this.localized("عارض التصميم ثلاثي الأبعاد", "3D design viewer"));

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: "low-power",
        precision: "mediump",
        alpha: false,
        stencil: false,
        preserveDrawingBuffer: false,
      });
    } catch {
      this.canvas = canvas;
      this.showStatus(this.localized("هذا المتصفح أو الجهاز لا يدعم WebGL 2 المطلوب للعارض ثلاثي الأبعاد.", "This browser or device does not support the WebGL 2 required by the 3D viewer."));
      updateViewportMetrics({ ...emptyMetrics });
      return false;
    }

    this.canvas = canvas;
    this.renderer = renderer;
    this.hasMsaa = renderer.getContextAttributes()?.antialias === true;
    renderer.info.autoReset = false;
    renderer.setClearColor(0xf0f1f4, 1);

    const scene = new THREE.Scene();
    this.scene = scene;
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
    camera.position.set(6, 5, 7);
    camera.lookAt(0, 0, 0);
    this.camera = camera;

    const grid = new THREE.GridHelper(16, 16, 0x8992a3, 0xaeb4c0);
    grid.position.y = -0.002;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const material of gridMaterials) {
      material.transparent = true;
      material.opacity = 0.52;
      material.depthWrite = false;
    }
    scene.add(grid);
    this.grid = grid;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x777b85, 1.5));
    scene.add(new THREE.AmbientLight(0xffffff, 0.3));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
    keyLight.position.set(4, 8, 6);
    keyLight.castShadow = false;
    scene.add(keyLight);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = false;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    controls.addEventListener("change", this.scheduleRender);
    this.controls = controls;

    canvas.addEventListener("webglcontextlost", this.handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", this.handleContextRestored, false);

    if (!this.hasMsaa) {
      const composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      const fxaa = new ShaderPass(FXAAShader);
      this.fxaaPass = fxaa;
      composer.addPass(fxaa);
      this.composer = composer;
    }

    host.append(canvas);
    return true;
  }

  private applyTheme(host: HTMLElement): void {
    if (!this.scene || !this.grid || !this.renderer) return;
    this.scene.background = readCssColor(host, "--viewport-bg", "#f0f1f4");
    const gridColor = readCssColor(host, "--grid-line", "#aeb4c0");
    const gridMaterials = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material];
    for (const material of gridMaterials) {
      if ("color" in material && material.color instanceof THREE.Color) material.color.copy(gridColor);
    }
    this.renderer.setClearColor(this.scene.background, 1);
  }

  private resize(): void {
    if (!this.host || !this.renderer || !this.camera) return;
    const bounds = this.host.getBoundingClientRect();
    const width = Math.floor(bounds.width);
    const height = Math.floor(bounds.height);
    if (width < 1 || height < 1) return;

    const landscape = width >= height;
    const maxWidth = landscape ? 1280 : 720;
    const maxHeight = landscape ? 720 : 1280;
    const isMobile = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
    const deviceRatio = Math.max(1, window.devicePixelRatio || 1);
    const maxPixelRatio = isMobile ? 1.5 : 2;
    const pixelRatio = Math.min(maxPixelRatio, deviceRatio, maxWidth / width, maxHeight / height);
    const safePixelRatio = Math.max(0.25, pixelRatio);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(safePixelRatio);
    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setPixelRatio(safePixelRatio);
      this.composer.setSize(width, height);
    }
    if (this.fxaaPass) {
      const drawWidth = Math.max(1, Math.round(width * safePixelRatio));
      const drawHeight = Math.max(1, Math.round(height * safePixelRatio));
      this.fxaaPass.material.uniforms["resolution"]?.value.set(1 / drawWidth, 1 / drawHeight);
    }

    const drawingBuffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    updateViewportMetrics({
      ...getViewportMetrics(),
      width: Math.round(drawingBuffer.x),
      height: Math.round(drawingBuffer.y),
      pixelRatio: safePixelRatio,
      antialias: this.hasMsaa,
    });
    if (this.canvas) {
      this.canvas.dataset.renderWidth = String(Math.round(drawingBuffer.x));
      this.canvas.dataset.renderHeight = String(Math.round(drawingBuffer.y));
      this.canvas.dataset.pixelRatio = safePixelRatio.toFixed(2);
      this.canvas.dataset.antialias = String(this.hasMsaa);
      this.canvas.dataset.fxaaEnabled = String(!this.hasMsaa);
    }
    this.scheduleRender();
  }

  private readonly scheduleRender = (): void => {
    if (this.renderScheduled || this.contextLost || !this.renderer) return;
    this.renderScheduled = true;
    window.requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.renderNow();
    });
  };

  private renderNow(): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    if (!renderer || !scene || !camera || this.contextLost) return;
    const start = performance.now();
    renderer.info.reset();
    if (this.composer) this.composer.render();
    else renderer.render(scene, camera);
    const end = performance.now();
    const interval = this.lastRenderAt > 0 ? end - this.lastRenderAt : 0;
    this.lastRenderAt = end;
    const drawingBuffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    const next: ViewportMetrics = {
      fps: interval > 0 && interval < 1500 ? Math.max(1, Math.round(1000 / interval)) : 0,
      triangles: renderer.info.render.triangles,
      drawCalls: renderer.info.render.calls,
      renderMs: Math.max(0, end - start),
      width: Math.round(drawingBuffer.x),
      height: Math.round(drawingBuffer.y),
      pixelRatio: renderer.getPixelRatio(),
      antialias: this.hasMsaa,
    };
    updateViewportMetrics(next);
    if (this.canvas) {
      this.canvas.dataset.renderMs = next.renderMs.toFixed(2);
      this.canvas.dataset.renderedTriangles = String(next.triangles);
      this.canvas.dataset.drawCalls = String(next.drawCalls);
    }
    if (this.fpsResetTimer !== null) window.clearTimeout(this.fpsResetTimer);
    this.fpsResetTimer = window.setTimeout(() => {
      if (this.lastRenderAt === end) {
        updateViewportMetrics({ ...getViewportMetrics(), fps: 0 });
      }
    }, 1100);
  }

  private showStatus(message: string): void {
    if (!this.status) return;
    this.status.textContent = message;
    this.status.hidden = message.length === 0;
  }

  private localized(arabic: string, english: string): string {
    return document.documentElement.lang === "en" ? english : arabic;
  }
}

export function mountDesignViewport(host: HTMLElement): void {
  if (!activeViewport) activeViewport = new DesignViewport();
  activeViewport.mount(host);
}

export function disposeDesignViewport(): void {
  activeViewport?.dispose();
  activeViewport = null;
}
