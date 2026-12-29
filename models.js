const VIDEO_MODELS = Object.freeze({
  "firefly-video": { name: "Firefly Video", durations: [5], ratios: ["16:9", "9:16", "1:1"] },
  "veo-3-1": { name: "Veo 3.1", durations: [4, 6, 8], ratios: ["16:9", "9:16"] },
  "veo-3-1-fast": { name: "Veo 3.1 Fast", durations: [4, 6, 8], ratios: ["16:9", "9:16"] },
  "runway-gen-4-5": { name: "Runway Gen-4.5", durations: [5, 8, 10], ratios: ["16:9"] },
  "ray-3": { name: "Ray3", durations: [5, 10], ratios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "9:21"] },
  "ray-2": { name: "Ray2", durations: [5, 9], ratios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "9:21"] },
});

if (typeof module === "object") module.exports = VIDEO_MODELS;

