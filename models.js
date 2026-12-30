const VIDEO_MODELS = Object.freeze({
  "gemini-omni-1-1": {
    name: "Gemini Omni Flash 1.1",
    fireflyNames: ["Gemini Omni Flash 1.1", "Omni Flash 1.1", "Gemini Omni 1.1 Flash", "Gemini Omni 1.1"],
    durations: [10],
    selectDuration: true,
    fixedResolution: "720p",
    ratios: ["16:9", "9:16"],
    frames: ["first"],
    references: { limit: 4 },
  },
  "firefly-video": { name: "Firefly Video", durations: [5], ratios: ["16:9", "9:16", "1:1"], frames: ["first", "last"] },
  "veo-3-1": { name: "Veo 3.1", durations: [4, 6, 8], ratios: ["16:9", "9:16"], frames: ["first", "last"], references: { limit: 3, duration: 8, ratio: "16:9" } },
  "veo-3-1-fast": { name: "Veo 3.1 Fast", durations: [4, 6, 8], ratios: ["16:9", "9:16"], frames: ["first", "last"] },
  "runway-gen-4-5": { name: "Runway Gen-4.5", durations: [5, 8, 10], ratios: ["16:9"], frames: ["first"], fixedResolution: "720p" },
  "ray-3": { name: "Ray3", durations: [5, 10], ratios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "9:21"], frames: ["first", "last"] },
  "ray-2": { name: "Ray2", durations: [5, 9], ratios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "9:21"], frames: ["first", "last"] },
});

if (typeof module === "object") module.exports = VIDEO_MODELS;

