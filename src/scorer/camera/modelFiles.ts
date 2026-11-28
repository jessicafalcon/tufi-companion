// Where the model and wasm files are served from: static files in public/models/, each with a
// versioned name, so they can be cached for good. A new version is a new name.
//
// The models' names end with the first 8 characters of the file's SHA-256. The wasm files keep
// the names the library asks for, inside a folder named after the library's version. copyWasm.mjs
// copies them there from the installed library.
export const TASKS_VISION_VERSION = '1.2.3';

export const MODEL_FILES = {
  /** Folder holding vision_wasm_internal.js and vision_wasm_internal.wasm. */
  wasmDir: `/models/tasks-vision-${TASKS_VISION_VERSION}`,
  /** MediaPipe Pose Landmarker, full. 9,398,198 bytes. */
  pose: '/models/pose_landmarker_full-4eaa5eb7.task',
  /** MediaPipe Face Landmarker, float16, version 1. 3,758,596 bytes. */
  face: '/models/face_landmarker-f16-v1-64184e22.task',
} as const;
