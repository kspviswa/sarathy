/**
 * Voice notes, recorded in a format every device can play back. An iPhone records
 * and plays MP4; a WebM note made elsewhere often shows no length there.
 */
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus"];

export function newRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported?.(type));
  return new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
}

export function recordingFile(chunks: Blob[], mimeType: string): File {
  const type = mimeType.split(";")[0] || "audio/webm";
  const ext = type === "audio/mp4" ? "m4a" : type === "audio/ogg" ? "ogg" : "webm";
  return new File(chunks, `voice-${Date.now()}.${ext}`, { type });
}
