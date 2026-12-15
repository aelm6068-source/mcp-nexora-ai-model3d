import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import type { PrimitiveType } from "./engine/limits";
import type { DesignReferenceFrame, DesignReferenceImage, DesignViewportBridge } from "./design-bridge";
import type { CaptureViewAngle, CaptureViewsCommand, CompareToReferenceCommand, Transform } from "./engine/schemas";
import { alphaPixelsToSilhouette, compareSilhouettes, extractReferenceSilhouette } from "./engine/reference-comparison";
import { parseGlbBlob } from "./glb-import";
import { emptyMetrics, getViewportMetrics, updateViewportMetrics, type ViewportMetrics } from "./renderer-metrics";
import type { ExportFile, ExportOptions } from "./exporters";

let activeViewport: DesignViewport | null = null;

export interface CapturedView {
  view: CaptureViewAngle;
  dataUrl: string;
  width: number;
  height: number;
  camera: { position: [number, number, number]; target: [number, number, number]; up: [number, number, number]; fov: number; near: number; far: number; aspect: number };
}

export interface CapturedViewsResult {
  format: "png" | "jpeg";
  target: { scope: "scene" } | { scope: "object"; object_id: string };
  width: number;
  height: number;
  views: CapturedView[];
  contactSheet?: { dataUrl: string; width: number; height: number };
}

export interface ReferenceComparisonResult {
  view: CaptureViewAngle;
  score: number;
  iou: number;
  referenceAspectRatio: number;
  modelAspectRatio: number;
  aspectRatioSimilarity: number;
  backgroundMode: "alpha" | "edge";
  width: number;
  height: number;
  differenceDataUrl: string;
  viewScores: Array<{ view: CaptureViewAngle; score: number }>;
}

function readCssColor(host: HTMLElement, property: string, fallback: string): THREE.Color {
  const value = getComputedStyle(host).getPropertyValue(property).trim();
  try {
    return new THREE.Color(value || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

function cloneTransform(object: THREE.Object3D): Transform {
  return {
    position: [object.position.x, object.position.y, object.position.z],
    rotation: [
      THREE.MathUtils.radToDeg(object.rotation.x),
      THREE.MathUtils.radToDeg(object.rotation.y),
      THREE.MathUtils.radToDeg(object.rotation.z),
    ],
    scale: [object.scale.x, object.scale.y, object.scale.z],
  };
}

function setMeshTransform(mesh: THREE.Object3D, transform: Transform): void {
  mesh.position.set(...transform.position);
  mesh.rotation.set(
    THREE.MathUtils.degToRad(transform.rotation[0]),
    THREE.MathUtils.degToRad(transform.rotation[1]),
    THREE.MathUtils.degToRad(transform.rotation[2]),
  );
  mesh.scale.set(...transform.scale);
}

function createGeometry(primitive: PrimitiveType): THREE.BufferGeometry {
  switch (primitive) {
    case "cube": return new THREE.BoxGeometry(1, 1, 1);
    case "sphere": return new THREE.SphereGeometry(0.5, 32, 16);
    case "cylinder": return new THREE.CylinderGeometry(0.5, 0.5, 1, 32, 1, false);
    case "cone": return new THREE.ConeGeometry(0.5, 1, 32, 1);
    case "plane": return new THREE.PlaneGeometry(1, 1);
    case "torus": return new THREE.TorusGeometry(0.5, 0.2, 8, 12);
  }
}

function vectorTuple(value: THREE.Vector3): [number, number, number] {
  return [value.x, value.y, value.z];
}

function referenceFrameKey(frame: DesignReferenceFrame): string {
  return `${frame.view}:${frame.image_width_px}:${frame.image_height_px}:${frame.height_m}:${frame.anchor}:${frame.tolerance}`;
}

function referencePlaneTransform(frame: DesignReferenceFrame): { width: number; height: number; position: THREE.Vector3; rotation: THREE.Euler } {
  const height = frame.height_m;
  const width = height * (frame.image_width_px / Math.max(1, frame.image_height_px));
  const y = frame.anchor === "bottom" ? height / 2 : 0;
  switch (frame.view) {
    case "back": return { width, height, position: new THREE.Vector3(0, y, 0), rotation: new THREE.Euler(0, Math.PI, 0) };
    case "left": return { width, height, position: new THREE.Vector3(0, y, 0), rotation: new THREE.Euler(0, -Math.PI / 2, 0) };
    case "right": return { width, height, position: new THREE.Vector3(0, y, 0), rotation: new THREE.Euler(0, Math.PI / 2, 0) };
    case "top": return { width, height, position: new THREE.Vector3(0, 0.005, 0), rotation: new THREE.Euler(-Math.PI / 2, 0, 0) };
    case "front":
    case "three_quarter": return { width, height, position: new THREE.Vector3(0, y, 0), rotation: new THREE.Euler(0, 0, 0) };
  }
}

function flipPixelRows(pixels: Uint8Array, width: number, height: number): void {
  const rowBytes = width * 4;
  const temporary = new Uint8Array(rowBytes);
  for (let top = 0, bottom = height - 1; top < bottom; top += 1, bottom -= 1) {
    const topOffset = top * rowBytes;
    const bottomOffset = bottom * rowBytes;
    temporary.set(pixels.subarray(topOffset, topOffset + rowBytes));
    pixels.copyWithin(topOffset, bottomOffset, bottomOffset + rowBytes);
    pixels.set(temporary, bottomOffset);
  }
}

function canvasDataUrl(canvas: HTMLCanvasElement, format: "png" | "jpeg"): string {
  const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
  return format === "jpeg" ? canvas.toDataURL(mimeType, 0.92) : canvas.toDataURL(mimeType);
}

function loadDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not assemble the capture contact sheet."));
    image.src = dataUrl;
  });
}

async function makeContactSheet(views: readonly CapturedView[], maxDimension: number, format: "png" | "jpeg"): Promise<{ dataUrl: string; width: number; height: number }> {
  const columns = Math.ceil(Math.sqrt(views.length));
  const rows = Math.ceil(views.length / columns);
  const scale = Math.min(1, maxDimension / (columns * views[0]!.width), maxDimension / (rows * views[0]!.height));
  const cellWidth = Math.max(1, Math.floor(views[0]!.width * scale));
  const cellHeight = Math.max(1, Math.floor(views[0]!.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = columns * cellWidth;
  canvas.height = rows * cellHeight;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Could not create a 2D canvas for the contact sheet.");
  context.fillStyle = "#e8eaee";
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const [index, view] of views.entries()) {
    const image = await loadDataUrlImage(view.dataUrl);
    context.drawImage(image, (index % columns) * cellWidth, Math.floor(index / columns) * cellHeight, cellWidth, cellHeight);
    image.onload = null;
    image.onerror = null;
  }
  const result = { dataUrl: canvasDataUrl(canvas, format), width: canvas.width, height: canvas.height };
  canvas.width = 0;
  canvas.height = 0;
  return result;
}

class DesignViewport {
  private canvas: HTMLCanvasElement | null = null;
  private host: HTMLElement | null = null;
  private status: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private transformControls: TransformControls | null = null;
  private grid: THREE.GridHelper | null = null;
  private composer: EffectComposer | null = null;
  private fxaaPass: ShaderPass | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private readonly meshes = new Map<string, THREE.Object3D>();
  private readonly webGroups = new Map<string, { group: THREE.Group; key: string }>();
  private readonly webNodeMeshes = new Map<string, THREE.Mesh>();
  private readonly referenceLayers = new Map<CaptureViewAngle, { image: DesignReferenceImage; frame: DesignReferenceFrame; object: THREE.Mesh; objectUrl: string; token: number }>();
  private readonly referenceTextureLoads = new Map<CaptureViewAngle, Promise<void>>();
  private referenceLoadToken = 0;
  private readonly pendingAssetLoads = new Map<string, string>();
  private bridge: DesignViewportBridge | null = null;
  private renderScheduled = false;
  private captureInProgress = false;
  private renderAfterCapture = false;
  private lastRenderAt = 0;
  private fpsResetTimer: number | null = null;
  private contextLost = false;
  private hasMsaa = false;
  private pointerStart: { x: number; y: number } | null = null;
  private transformPointer = false;
  private transformStart: Transform | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.showStatus(this.localized("فُقد اتصال عرض WebGL. انتظر استعادة الرسم.", "WebGL context lost. Waiting for rendering to recover."));
  };
  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.resize();
    this.syncSceneObjects();
    this.showStatus(this.localized("تمت استعادة العارض.", "The 3D viewer has recovered."));
    window.setTimeout(() => {
      if (!this.contextLost) this.showStatus("");
    }, 1800);
    this.scheduleRender();
  };
  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !event.isPrimary) return;
    this.pointerStart = { x: event.clientX, y: event.clientY };
  };
  private readonly handlePointerUp = (event: PointerEvent): void => {
    const start = this.pointerStart;
    this.pointerStart = null;
    if (!start || this.transformPointer || !this.canvas || !this.camera || !this.bridge) {
      this.transformPointer = false;
      return;
    }
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    const bounds = this.canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    this.pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...Array.from(this.meshes.values()), ...Array.from(this.webNodeMeshes.values())].filter((mesh) => mesh.visible), true);
    const webHit = hits.find((hit) => typeof hit.object.userData["webNodeId"] === "string");
    if (webHit) {
      this.bridge.onSelectWebNode?.(String(webHit.object.userData["webId"]), String(webHit.object.userData["webNodeId"]));
      return;
    }
    let hitObject: THREE.Object3D | null = hits[0]?.object ?? null;
    while (hitObject && typeof hitObject.userData["objectId"] !== "string") hitObject = hitObject.parent;
    const id = hitObject?.userData["objectId"];
    this.bridge.onSelect(typeof id === "string" ? id : null);
  };
  private readonly handlePointerCancel = (): void => {
    this.pointerStart = null;
    this.transformPointer = false;
  };
  private readonly handleDraggingChanged = (event: { value: unknown }): void => {
    if (this.controls) this.controls.enabled = !Boolean(event.value);
  };
  private readonly handleTransformMouseDown = (): void => {
    const selectedId = this.bridge?.selectedId;
    const mesh = selectedId ? this.meshes.get(selectedId) : undefined;
    this.transformPointer = true;
    this.transformStart = mesh ? cloneTransform(mesh) : null;
  };
  private readonly handleTransformMouseUp = (): void => {
    const selectedId = this.bridge?.selectedId;
    const mesh = selectedId ? this.meshes.get(selectedId) : undefined;
    const before = this.transformStart;
    this.transformStart = null;
    if (!selectedId || !mesh || !before || !this.bridge) return;
    const after = cloneTransform(mesh);
    if (before.position.every((value, index) => Math.abs(value - after.position[index]!) < 1e-5)
      && before.rotation.every((value, index) => Math.abs(value - after.rotation[index]!) < 1e-4)
      && before.scale.every((value, index) => Math.abs(value - after.scale[index]!) < 1e-5)) return;
    this.bridge.onTransformCommit(selectedId, after);
  };

  mount(host: HTMLElement, bridge: DesignViewportBridge): void {
    this.bridge = bridge;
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
    this.syncSceneObjects();
    this.syncSelectionAndTool();
    this.resize();
    this.scheduleRender();
  }

  update(bridge: DesignViewportBridge): void {
    this.bridge = bridge;
    this.syncSceneObjects();
    this.syncSelectionAndTool();
    this.scheduleRender();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls?.dispose();
    this.controls = null;
    this.transformControls?.dispose();
    this.transformControls = null;
    if (this.canvas) {
      this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
      this.canvas.removeEventListener("pointerup", this.handlePointerUp);
      this.canvas.removeEventListener("pointercancel", this.handlePointerCancel);
      this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
      this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
      this.canvas.remove();
    }
    for (const mesh of this.meshes.values()) this.disposeObject(mesh);
    this.meshes.clear();
    for (const { group } of this.webGroups.values()) { this.scene?.remove(group); this.disposeObject(group); }
    this.webGroups.clear(); this.webNodeMeshes.clear();
    this.disposeReferenceLayers();
    this.pendingAssetLoads.clear();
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
    this.bridge = null;
    this.lastRenderAt = 0;
    this.contextLost = false;
    if (this.fpsResetTimer !== null) window.clearTimeout(this.fpsResetTimer);
    this.fpsResetTimer = null;
    updateViewportMetrics({ ...emptyMetrics });
  }

  getRenderer(): THREE.WebGLRenderer | null {
    return this.renderer;
  }

  async exportFiles(options: ExportOptions): Promise<ExportFile[]> {
    const exportScene = new THREE.Group();
    exportScene.name = "NexoraScene";
    for (const mesh of this.meshes.values()) {
      if (mesh.visible) exportScene.add(mesh);
    }
    const exporter = await import("./exporters");
    return exporter.exportSceneFiles(exportScene, options);
  }

  async captureViews(request: CaptureViewsCommand, maxImageDimension: number): Promise<CapturedViewsResult> {
    const renderer = this.renderer;
    if (!renderer || !this.scene || !this.camera || this.contextLost) throw new Error("The 3D renderer is not ready for capture.");
    if (this.captureInProgress) throw new Error("A view capture is already in progress.");
    if (request.object_id && this.pendingAssetLoads.has(request.object_id)) throw new Error("Wait for the selected GLB model to finish loading before capture.");
    if (!request.object_id && this.pendingAssetLoads.size > 0) throw new Error("Wait for imported GLB models to finish loading before capturing the whole scene.");

    const selected = request.object_id ? this.meshes.get(request.object_id) : undefined;
    if (request.object_id && !selected) throw new Error(`Object "${request.object_id}" is not available in the viewport.`);
    if (request.object_id && selected && !selected.visible) throw new Error("The selected object is hidden; show it before capture.");
    const sourceRoots = request.object_id
      ? [selected!]
      : Array.from(this.meshes.values()).filter((object) => object.visible);
    if (sourceRoots.length === 0) throw new Error("There are no visible models to capture.");

    const background = new THREE.Color(0xe8eaee);
    const captureScene = new THREE.Scene();
    captureScene.background = background;
    captureScene.add(new THREE.AmbientLight(0xffffff, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(4, 7, 6);
    captureScene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-5, 3, -4);
    captureScene.add(fill);
    const clonedRoots = sourceRoots.map((root) => root.clone(true));
    clonedRoots.forEach((root) => captureScene.add(root));
    captureScene.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    clonedRoots.forEach((root) => bounds.expandByObject(root));
    if (bounds.isEmpty()) throw new Error("The selected model has no renderable bounds.");
    const center = bounds.getCenter(new THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const aspect = request.width / request.height;
    const fov = 35;
    const verticalFov = THREE.MathUtils.degToRad(fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
    const distance = Math.max(0.1, sphere.radius * 1.18 / Math.sin(Math.min(verticalFov, horizontalFov) / 2));
    const near = Math.max(0.01, distance - sphere.radius * 1.5);
    const far = distance + sphere.radius * 2.5;
    const directionByView: Readonly<Record<CaptureViewAngle, THREE.Vector3>> = {
      front: new THREE.Vector3(0, 0, 1),
      back: new THREE.Vector3(0, 0, -1),
      left: new THREE.Vector3(-1, 0, 0),
      right: new THREE.Vector3(1, 0, 0),
      top: new THREE.Vector3(0, 1, 0),
      three_quarter: new THREE.Vector3(1, 0.72, 1).normalize(),
    };

    const target = new THREE.WebGLRenderTarget(request.width, request.height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    target.texture.colorSpace = THREE.SRGBColorSpace;

    const previousTarget = renderer.getRenderTarget();
    const previousViewport = renderer.getViewport(new THREE.Vector4());
    const previousScissor = renderer.getScissor(new THREE.Vector4());
    const previousScissorTest = renderer.getScissorTest();
    const previousClearColor = renderer.getClearColor(new THREE.Color()).clone();
    const previousClearAlpha = renderer.getClearAlpha();
    const previousAutoClear = renderer.autoClear;
    const views: CapturedView[] = [];
    this.captureInProgress = true;
    this.renderAfterCapture = false;
    let captureGrid: THREE.GridHelper | null = null;

    try {
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.setViewport(0, 0, request.width, request.height);
      renderer.setScissorTest(false);
      renderer.setClearColor(background, 1);
      captureGrid = request.grid ? this.createCaptureGrid(bounds) : null;
      for (const view of request.views) {
        const direction = directionByView[view];
        const camera = new THREE.PerspectiveCamera(fov, aspect, near, far);
        if (view === "top") camera.up.set(0, 0, -1);
        camera.position.copy(center).addScaledVector(direction, distance);
        camera.lookAt(center);
        camera.updateMatrixWorld(true);
        renderer.setRenderTarget(target);
        renderer.setViewport(0, 0, request.width, request.height);
        renderer.clear(true, true, true);
        const reference = request.overlay_reference && this.bridge?.referenceVisible !== false
          ? await this.ensureReferenceLayer(view)
          : null;
        if (reference) {
          reference.userData["captureDecoration"] = true;
          captureScene.add(reference);
        }
        if (captureGrid) captureScene.add(captureGrid);
        renderer.render(captureScene, camera);
        if (reference) captureScene.remove(reference);
        if (captureGrid) captureScene.remove(captureGrid);
        const pixels = new Uint8Array(request.width * request.height * 4);
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, request.width, request.height, pixels);
        flipPixelRows(pixels, request.width, request.height);
        const canvas = document.createElement("canvas");
        canvas.width = request.width;
        canvas.height = request.height;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Could not create a 2D canvas for the captured view.");
        context.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), request.width, request.height), 0, 0);
        const up = camera.up.clone();
        const dataUrl = canvasDataUrl(canvas, request.format);
        canvas.width = 0;
        canvas.height = 0;
        views.push({
          view,
          dataUrl,
          width: request.width,
          height: request.height,
          camera: { position: vectorTuple(camera.position), target: vectorTuple(center), up: vectorTuple(up), fov, near, far, aspect },
        });
      }
      const result: CapturedViewsResult = {
        format: request.format,
        target: request.object_id ? { scope: "object", object_id: request.object_id } : { scope: "scene" },
        width: request.width,
        height: request.height,
        views,
        ...(request.contact_sheet ? { contactSheet: await makeContactSheet(views, maxImageDimension, request.format) } : {}),
      };
      return result;
    } finally {
      try {
        if (this.renderer === renderer) {
          renderer.setRenderTarget(previousTarget);
          renderer.setViewport(previousViewport);
          renderer.setScissor(previousScissor);
          renderer.setScissorTest(previousScissorTest);
          renderer.setClearColor(previousClearColor, previousClearAlpha);
          renderer.autoClear = previousAutoClear;
        }
      } finally {
        if (captureGrid) {
          captureGrid.geometry.dispose();
          const materials = Array.isArray(captureGrid.material) ? captureGrid.material : [captureGrid.material];
          materials.forEach((material) => material.dispose());
        }
        captureScene.clear();
        target.dispose();
        this.captureInProgress = false;
        if (this.renderAfterCapture) {
          this.renderAfterCapture = false;
          this.scheduleRender();
        }
      }
    }
  }

  private async waitForObjectMesh(objectId: string): Promise<void> {
    const deadline = performance.now() + 30_000;
    while (this.pendingAssetLoads.has(objectId)) {
      if (performance.now() >= deadline) throw new Error("Timed out waiting for the imported model to finish loading.");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
    }
    if (!this.meshes.has(objectId)) throw new Error(`Object "${objectId}" is not available in the viewport.`);
  }

  async compareToReference(request: CompareToReferenceCommand, referenceBlob: Blob): Promise<ReferenceComparisonResult> {
    const renderer = this.renderer;
    if (!renderer || !this.scene || !this.camera || this.contextLost) throw new Error("The 3D renderer is not ready for comparison.");
    if (this.captureInProgress) throw new Error("Another off-screen render is already in progress.");
    if (request.object_id) await this.waitForObjectMesh(request.object_id);
    else if (this.pendingAssetLoads.size > 0) await Promise.all([...this.pendingAssetLoads.keys()].map((id) => this.waitForObjectMesh(id)));

    const selected = request.object_id ? this.meshes.get(request.object_id) : undefined;
    if (request.object_id && !selected) throw new Error(`Object "${request.object_id}" is not available in the viewport.`);
    if (request.object_id && selected && !selected.visible) throw new Error("The selected object is hidden; show it before comparison.");
    const sourceRoots = request.object_id
      ? [selected!]
      : Array.from(this.meshes.values()).filter((object) => object.visible);
    if (sourceRoots.length === 0) throw new Error("There are no visible models to compare.");

    const size = 256;
    const canvas = document.createElement("canvas");
    let bitmap: ImageBitmap | null = null;
    let referencePixels: ImageData | null = null;
    let comparisonScene: THREE.Scene | null = null;
    let silhouetteMaterial: THREE.MeshBasicMaterial | null = null;
    let target: THREE.WebGLRenderTarget | null = null;
    let rendererStateCaptured = false;
    const previousTarget = renderer.getRenderTarget();
    const previousViewport = renderer.getViewport(new THREE.Vector4());
    const previousScissor = renderer.getScissor(new THREE.Vector4());
    const previousScissorTest = renderer.getScissorTest();
    const previousClearColor = renderer.getClearColor(new THREE.Color()).clone();
    const previousClearAlpha = renderer.getClearAlpha();
    const previousAutoClear = renderer.autoClear;
    const resultCanvas = document.createElement("canvas");
    this.captureInProgress = true;
    this.renderAfterCapture = false;

    try {
      if (typeof createImageBitmap !== "function") throw new Error("This browser cannot decode the stored reference image.");
      bitmap = await createImageBitmap(referenceBlob);
      const scale = Math.min(1, size / bitmap.width, size / bitmap.height);
      const referenceWidth = Math.max(1, Math.round(bitmap.width * scale));
      const referenceHeight = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = referenceWidth;
      canvas.height = referenceHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not read the stored reference image.");
      context.clearRect(0, 0, referenceWidth, referenceHeight);
      context.drawImage(bitmap, 0, 0, referenceWidth, referenceHeight);
      referencePixels = context.getImageData(0, 0, referenceWidth, referenceHeight);
      bitmap.close();
      bitmap = null;
      const extractedReference = extractReferenceSilhouette(referencePixels.data, referenceWidth, referenceHeight, request.background_tolerance);
      if (!extractedReference.silhouette.data.some((value) => value === 1)) throw new Error("No foreground silhouette was found in the reference image. Adjust its background or tolerance.");

      comparisonScene = new THREE.Scene();
      silhouetteMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false });
      const clonedRoots = sourceRoots.map((root) => root.clone(true));
      for (const root of clonedRoots) {
        root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) mesh.material = silhouetteMaterial!;
        });
        comparisonScene!.add(root);
      }
      comparisonScene.updateMatrixWorld(true);
      const bounds = new THREE.Box3();
      clonedRoots.forEach((root) => bounds.expandByObject(root));
      if (bounds.isEmpty()) throw new Error("The selected model has no renderable bounds.");
      const center = bounds.getCenter(new THREE.Vector3());
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      const radius = Math.max(sphere.radius, 0.01);
      const halfSize = radius * 1.08;
      const distance = Math.max(0.1, radius * 3);
      const near = 0.01;
      const far = distance + radius * 4;
      const directionByView: Readonly<Record<CaptureViewAngle, THREE.Vector3>> = {
        front: new THREE.Vector3(0, 0, 1),
        back: new THREE.Vector3(0, 0, -1),
        left: new THREE.Vector3(-1, 0, 0),
        right: new THREE.Vector3(1, 0, 0),
        top: new THREE.Vector3(0, 1, 0),
        three_quarter: new THREE.Vector3(1, 0.72, 1).normalize(),
      };
      target = new THREE.WebGLRenderTarget(size, size, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
      });
      rendererStateCaptured = true;
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.setViewport(0, 0, size, size);
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);

      const angles: readonly CaptureViewAngle[] = request.search_best_view
        ? ["front", "back", "left", "right", "top", "three_quarter"]
        : [request.angle];
      const scoredViews: Array<{ view: CaptureViewAngle; comparison: ReturnType<typeof compareSilhouettes> }> = [];
      for (const view of angles) {
        const camera = new THREE.OrthographicCamera(-halfSize, halfSize, halfSize, -halfSize, near, far);
        if (view === "top") camera.up.set(0, 0, -1);
        camera.position.copy(center).addScaledVector(directionByView[view], distance);
        camera.lookAt(center);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        renderer.setRenderTarget(target);
        renderer.setViewport(0, 0, size, size);
        renderer.clear(true, true, true);
        renderer.render(comparisonScene, camera);
        const pixels = new Uint8Array(size * size * 4);
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size, pixels);
        flipPixelRows(pixels, size, size);
        const modelSilhouette = alphaPixelsToSilhouette(pixels, size, size);
        const comparison = compareSilhouettes(extractedReference.silhouette, modelSilhouette, size);
        scoredViews.push({ view, comparison });
      }

      const best = scoredViews.reduce((current, candidate) => candidate.comparison.score > current.comparison.score ? candidate : current);
      resultCanvas.width = size;
      resultCanvas.height = size;
      const resultContext = resultCanvas.getContext("2d");
      if (!resultContext) throw new Error("Could not create the reference difference image.");
      const differencePixels = new Uint8ClampedArray(best.comparison.differenceRgba.length);
      differencePixels.set(best.comparison.differenceRgba);
      resultContext.putImageData(new ImageData(differencePixels, size, size), 0, 0);
      return {
        view: best.view,
        score: best.comparison.score,
        iou: best.comparison.iou,
        referenceAspectRatio: best.comparison.referenceAspectRatio,
        modelAspectRatio: best.comparison.modelAspectRatio,
        aspectRatioSimilarity: best.comparison.aspectRatioSimilarity,
        backgroundMode: extractedReference.mode,
        width: size,
        height: size,
        differenceDataUrl: resultCanvas.toDataURL("image/png"),
        viewScores: scoredViews.map(({ view, comparison }) => ({ view, score: comparison.score })),
      };
    } finally {
      try {
        if (rendererStateCaptured && this.renderer === renderer) {
          renderer.setRenderTarget(previousTarget);
          renderer.setViewport(previousViewport);
          renderer.setScissor(previousScissor);
          renderer.setScissorTest(previousScissorTest);
          renderer.setClearColor(previousClearColor, previousClearAlpha);
          renderer.autoClear = previousAutoClear;
        }
      } finally {
        bitmap?.close();
        canvas.width = 0;
        canvas.height = 0;
        resultCanvas.width = 0;
        resultCanvas.height = 0;
        comparisonScene?.clear();
        silhouetteMaterial?.dispose();
        target?.dispose();
        this.captureInProgress = false;
        if (this.renderAfterCapture) {
          this.renderAfterCapture = false;
          this.scheduleRender();
        }
      }
    }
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
      this.showStatus(this.localized("هذا المتصفح أو الجهاز لا يدعم WebGL 2 المطلوب للعارض ثلاثي الأبعاد.", "This browser or device does not support WebGL 2 required by the 3D viewer."));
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

    const transformControls = new TransformControls(camera, canvas);
    transformControls.setSize(matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0 ? 0.85 : 0.75);
    transformControls.setSpace("world");
    transformControls.addEventListener("dragging-changed", this.handleDraggingChanged);
    transformControls.addEventListener("change", this.scheduleRender);
    transformControls.addEventListener("mouseDown", this.handleTransformMouseDown);
    transformControls.addEventListener("mouseUp", this.handleTransformMouseUp);
    scene.add(transformControls.getHelper());
    this.transformControls = transformControls;

    canvas.addEventListener("pointerdown", this.handlePointerDown);
    canvas.addEventListener("pointerup", this.handlePointerUp);
    canvas.addEventListener("pointercancel", this.handlePointerCancel);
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

  private syncSceneObjects(): void {
    const scene = this.scene;
    const bridge = this.bridge;
    if (!scene || !bridge) return;
    const incomingIds = new Set(bridge.objects.map((object) => object.id));
    for (const [id, mesh] of this.meshes) {
      if (incomingIds.has(id)) continue;
      scene.remove(mesh);
      this.disposeObject(mesh);
      this.meshes.delete(id);
      this.pendingAssetLoads.delete(id);
    }
    for (const object of bridge.objects) {
      let mesh = this.meshes.get(object.id);
      if (object.primitive === "imported") {
        const blob = bridge.assets.get(object.assetId);
        if (!mesh && blob && this.pendingAssetLoads.get(object.id) !== object.assetId && this.renderer) {
          const assetId = object.assetId;
          this.pendingAssetLoads.set(object.id, assetId);
          void parseGlbBlob(blob, this.renderer).then((model) => {
            const current = this.bridge?.objects.find((candidate) => candidate.id === object.id);
            if (!current || current.primitive !== "imported" || current.assetId !== assetId || !this.scene) {
              this.disposeObject(model);
              return;
            }
            model.name = current.name;
            model.userData["objectId"] = current.id;
            model.userData["assetId"] = assetId;
            model.visible = !this.bridge?.hiddenIds.has(current.id);
            setMeshTransform(model, current.transform);
            this.meshes.set(current.id, model);
            this.scene.add(model);
            this.pendingAssetLoads.delete(current.id);
            this.syncSelectionAndTool();
            this.scheduleRender();
          }).catch((error: unknown) => {
            this.pendingAssetLoads.delete(object.id);
            const message = error instanceof Error ? error.message : "Could not load imported GLB.";
            this.showStatus(this.localized(`تعذر تحميل الأصل المحلي: ${message}`, `Could not load the local GLB asset: ${message}`));
          });
        }
        if (mesh) {
          mesh.name = object.name;
          mesh.visible = !bridge.hiddenIds.has(object.id);
          setMeshTransform(mesh, object.transform);
        }
        continue;
      }
      if (!mesh) {
        mesh = new THREE.Mesh(createGeometry(object.primitive), new THREE.MeshStandardMaterial({
          color: object.material.color,
          metalness: object.material.metalness,
          roughness: object.material.roughness,
        }));
        mesh.name = object.name;
        mesh.userData["objectId"] = object.id;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        this.meshes.set(object.id, mesh);
        scene.add(mesh);
      }
      mesh.name = object.name;
      mesh.visible = !bridge.hiddenIds.has(object.id);
      setMeshTransform(mesh, object.transform);
      const material = mesh instanceof THREE.Mesh ? mesh.material : null;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.color.set(object.material.color);
        material.metalness = object.material.metalness;
        material.roughness = object.material.roughness;
      }
    }
    if (bridge.selectedId && bridge.hiddenIds.has(bridge.selectedId)) bridge.onSelect(null);
    this.syncWebGraphs();
    this.syncReferenceLayers();
  }

  private syncWebGraphs(): void {
    const scene = this.scene; const bridge = this.bridge;
    if (!scene || !bridge) return;
    const webs = bridge.webs ?? [];
    const wanted = new Set(webs.map((web) => web.id));
    for (const [id, entry] of this.webGroups) if (!wanted.has(id)) { scene.remove(entry.group); this.disposeObject(entry.group); this.webGroups.delete(id); }
    this.webNodeMeshes.clear();
    for (const web of webs) {
      const key = JSON.stringify(web); const old = this.webGroups.get(web.id);
      if (old?.key === key) {
        old.group.traverse((object) => {
          if (!(object as THREE.Mesh).isMesh || typeof object.userData["webNodeId"] !== "string") return;
          const material = (object as THREE.Mesh).material;
          if (material instanceof THREE.MeshStandardMaterial) material.color.set(object.userData["webNodeId"] === bridge.selectedWebNodeId && object.userData["webId"] === web.id ? 0xffbd59 : 0x80a9ff);
          this.webNodeMeshes.set(`${web.id}:${String(object.userData["webNodeId"])}`, object as THREE.Mesh);
        });
        continue;
      }
      if (old) { scene.remove(old.group); this.disposeObject(old.group); }
      const group = new THREE.Group(); group.name = `Web ${web.name}`; group.userData["webId"] = web.id;
      const nodeById = new Map(web.nodes.map((node) => [node.id, node]));
      const linePoints: THREE.Vector3[] = [];
      for (const edge of web.edges) {
        const a = nodeById.get(edge.a); const b = nodeById.get(edge.b);
        if (a && b) { linePoints.push(new THREE.Vector3(...a.pos), new THREE.Vector3(...b.pos)); }
      }
      if (linePoints.length) {
        const geometry = new THREE.BufferGeometry().setFromPoints(linePoints);
        const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x73839c, transparent: true, opacity: 0.8, depthWrite: false }));
        lines.name = `Web edges ${web.id}`; group.add(lines);
      }
      for (const node of web.nodes) {
        const selected = node.id === bridge.selectedWebNodeId && web.id === bridge.selectedWebId;
        const radius = Math.max(0.025, Math.min(0.085, node.radius * 0.16));
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6), new THREE.MeshStandardMaterial({ color: selected ? 0xffbd59 : 0x80a9ff, roughness: 0.8, metalness: 0, depthWrite: true }));
        sphere.position.set(...node.pos); sphere.name = `Web node ${node.tag || node.id}`;
        sphere.userData["webId"] = web.id; sphere.userData["webNodeId"] = node.id;
        group.add(sphere); this.webNodeMeshes.set(`${web.id}:${node.id}`, sphere);
      }
      scene.add(group); this.webGroups.set(web.id, { group, key });
    }
    if (this.canvas) {
      this.canvas.dataset.selectedWebId = bridge.selectedWebId ?? "";
      this.canvas.dataset.selectedWebNodeId = bridge.selectedWebNodeId ?? "";
    }
  }

  private syncReferenceLayers(): void {
    const scene = this.scene;
    const bridge = this.bridge;
    if (!scene || !bridge) return;
    const frameByView = new Map((bridge.referenceFrames ?? []).map((frame) => [frame.view, frame]));
    const wanted = new Set<CaptureViewAngle>();
    for (const image of bridge.referenceImages ?? []) {
      const frame = frameByView.get(image.view);
      if (!frame) continue;
      wanted.add(image.view);
      const existing = this.referenceLayers.get(image.view);
      if (existing && existing.image.blob === image.blob && referenceFrameKey(existing.frame) === referenceFrameKey(frame)) {
        existing.object.visible = bridge.referenceVisible !== false;
        (existing.object.material as THREE.MeshBasicMaterial).opacity = Math.min(1, Math.max(0, bridge.referenceOpacity ?? 0.5));
        continue;
      }
      if (existing) this.removeReferenceLayer(image.view);
      const transform = referencePlaneTransform(frame);
      const geometry = new THREE.PlaneGeometry(transform.width, transform.height);
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: Math.min(1, Math.max(0, bridge.referenceOpacity ?? 0.5)), depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const object = new THREE.Mesh(geometry, material);
      object.name = `Reference ${image.view}`;
      object.userData["referenceView"] = image.view;
      object.position.copy(transform.position);
      object.rotation.copy(transform.rotation);
      object.visible = bridge.referenceVisible !== false;
      scene.add(object);
      const objectUrl = URL.createObjectURL(image.blob);
      const token = ++this.referenceLoadToken;
      this.referenceLayers.set(image.view, { image, frame, object, objectUrl, token });
      if (object.visible) this.loadReferenceTexture(image.view, objectUrl, material, token);
    }
    for (const view of this.referenceLayers.keys()) if (!wanted.has(view)) this.removeReferenceLayer(view);
  }

  private removeReferenceLayer(view: CaptureViewAngle): void {
    const layer = this.referenceLayers.get(view);
    if (!layer) return;
    layer.object.parent?.remove(layer.object);
    layer.object.geometry.dispose();
    const material = layer.object.material as THREE.MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    URL.revokeObjectURL(layer.objectUrl);
    this.referenceTextureLoads.delete(view);
    this.referenceLayers.delete(view);
  }

  private disposeReferenceLayers(): void {
    for (const view of Array.from(this.referenceLayers.keys())) this.removeReferenceLayer(view);
    this.referenceLoadToken += 1;
  }

  private loadReferenceTexture(view: CaptureViewAngle, objectUrl: string, material: THREE.MeshBasicMaterial, token: number): Promise<void> {
    const promise = new Promise<void>((resolve, reject) => {
      new THREE.TextureLoader().load(objectUrl, (texture) => {
        const current = this.referenceLayers.get(view);
        if (!current || current.token !== token) { texture.dispose(); resolve(); return; }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        material.map = texture;
        material.needsUpdate = true;
        resolve();
      }, undefined, reject);
    });
    this.referenceTextureLoads.set(view, promise);
    void promise.catch(() => {
      if (this.referenceLayers.get(view)?.token === token) this.removeReferenceLayer(view);
    });
    return promise;
  }

  private async ensureReferenceLayer(view: CaptureViewAngle): Promise<THREE.Mesh | null> {
    const layer = this.referenceLayers.get(view);
    if (!layer || !layer.object.visible) return null;
    await this.referenceTextureLoads.get(view);
    const current = this.referenceLayers.get(view);
    if (!current || !current.object.visible || !(current.object.material as THREE.MeshBasicMaterial).map) return null;
    const object = current.object.clone();
    object.userData["captureDecoration"] = true;
    return object;
  }

  private createCaptureGrid(bounds: THREE.Box3): THREE.GridHelper {
    const size = Math.max(1, Math.max(bounds.getSize(new THREE.Vector3()).x, bounds.getSize(new THREE.Vector3()).z) * 1.5);
    const grid = new THREE.GridHelper(size, Math.max(2, Math.ceil(size * 4)), 0x8992a3, 0xaeb4c0);
    grid.position.y = 0;
    grid.userData["captureDecoration"] = true;
    const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const material of materials) { material.transparent = true; material.opacity = 0.52; material.depthWrite = false; }
    return grid;
  }

  private syncSelectionAndTool(): void {
    const controls = this.transformControls;
    const bridge = this.bridge;
    if (!controls || !bridge) return;
    const selected = bridge.selectedId ? this.meshes.get(bridge.selectedId) : undefined;
    if (selected && selected.visible) controls.attach(selected);
    else controls.detach();
    if (bridge.tool === "select") controls.detach();
    else controls.setMode(bridge.tool === "move" ? "translate" : bridge.tool);
    if (this.canvas) {
      this.canvas.dataset.selectedObjectId = selected?.visible ? bridge.selectedId ?? "" : "";
      this.canvas.dataset.transformMode = bridge.tool === "move" ? "translate" : bridge.tool;
    }
  }

  private disposeObject(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if ((value as THREE.Texture | undefined)?.isTexture) (value as THREE.Texture).dispose();
        }
        material.dispose();
      }
    });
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
    if (this.captureInProgress) {
      this.renderAfterCapture = true;
      return;
    }
    if (this.renderScheduled || this.contextLost || !this.renderer) return;
    this.renderScheduled = true;
    window.requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.renderNow();
    });
  };

  private renderNow(): void {
    if (this.captureInProgress) {
      this.renderAfterCapture = true;
      return;
    }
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
      this.canvas.dataset.cameraPosition = camera.position.toArray().map((value) => value.toFixed(6)).join(",");
      this.canvas.dataset.cameraTarget = this.controls?.target.toArray().map((value) => value.toFixed(6)).join(",") ?? "";
    }
    if (this.fpsResetTimer !== null) window.clearTimeout(this.fpsResetTimer);
    this.fpsResetTimer = window.setTimeout(() => {
      if (this.lastRenderAt === end) updateViewportMetrics({ ...getViewportMetrics(), fps: 0 });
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

export function mountDesignViewport(host: HTMLElement, bridge: DesignViewportBridge): void {
  if (!activeViewport) activeViewport = new DesignViewport();
  activeViewport.mount(host, bridge);
}

export function updateDesignViewport(bridge: DesignViewportBridge): void {
  activeViewport?.update(bridge);
}

export async function exportDesignFiles(options: ExportOptions): Promise<ExportFile[]> {
  if (!activeViewport) throw new Error("The 3D scene is not ready yet.");
  return activeViewport.exportFiles(options);
}

export async function exportDesignGlb(): Promise<void> {
  const files = await exportDesignFiles({ format: "glb", name: "nexora-scene", axes: "Y-up", unit: "m", includeMaterials: true });
  for (const file of files) {
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export async function captureDesignViews(request: CaptureViewsCommand, maxImageDimension: number): Promise<CapturedViewsResult> {
  if (!activeViewport) throw new Error("The 3D scene is not ready yet.");
  return activeViewport.captureViews(request, maxImageDimension);
}

export async function compareDesignToReference(request: CompareToReferenceCommand, referenceBlob: Blob): Promise<ReferenceComparisonResult> {
  if (!activeViewport) throw new Error("The 3D scene is not ready yet.");
  return activeViewport.compareToReference(request, referenceBlob);
}

export function getDesignWebGLRenderer(): THREE.WebGLRenderer | null {
  return activeViewport?.getRenderer() ?? null;
}

export function disposeDesignViewport(): void {
  activeViewport?.dispose();
  activeViewport = null;
}
