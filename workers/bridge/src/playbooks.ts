export const MODEL_FROM_IMAGE_PLAYBOOK = `# Model from image — nexora://playbooks/model-from-image

1. Call analyze_reference(view) and use the returned silhouette bounds, width profile, and contour numbers first. Request a grid image only when numeric results leave an ambiguity; keep image sides at 512 px or less.
2. Call set_reference_frame(view, height_m, anchor) before generating geometry. Use the measured object height and bottom/center anchor consistently across views.
3. Create a sparse Web with web_create. Add only the structural nodes needed for the silhouette, connect them with web_edit, then enable mirror on the appropriate axis and choose a merge tolerance.
4. Produce a first low-resolution preview with fill_web(web_id, mode, resolution, smooth). Start at resolution 16–24; skin uses capsule/cone SDFs, revolve uses the front profile, and visual_hull needs 2–3 calibrated silhouettes.
5. Compare the generated object with each available reference view using compare_to_reference. Prefer IoU, aspect ratio, and numeric width/height errors over screenshots.
6. Adjust node positions/radii or mirror settings with atomic web_edit operations. Repeat fill and comparison as needed, up to 8 iterations by default; each edit/fill is deterministic for the same scene and parameters.
7. Once the silhouette is close, run fill_web again at a higher allowed resolution. Check the returned triangle, resolution, voxel, and level budgets before accepting the result.

Limits are enforced per project level and returned by get_environment and fill_web. Image bytes stay in local project storage and are only decoded locally for the worker; fill_web does not use image-derived materials, skeletons, or external 3D providers.`;
