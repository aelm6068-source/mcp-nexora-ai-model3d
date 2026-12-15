export const WEB_FILL_LIMITS = Object.freeze({
  weak: Object.freeze({ maxResolution: 32, maxVoxels: 34 ** 3, maxNodes: 64, maxEdges: 128 }),
  medium: Object.freeze({ maxResolution: 48, maxVoxels: 50 ** 3, maxNodes: 96, maxEdges: 192 }),
  strong: Object.freeze({ maxResolution: 64, maxVoxels: 66 ** 3, maxNodes: 128, maxEdges: 256 }),
});
