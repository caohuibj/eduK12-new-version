/** Vite emits each frozen WAV once. No network synthesis or device-specific voice selection. */
export function clipUrl(id: string) {
  return new URL(`./audio/${id}.wav`, import.meta.url).href
}
