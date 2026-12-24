/** Decodes a data: URL directly via Uint8Array.fromBase64/atob so file:// opens need zero fetch(). */
export async function urlToArrayBuffer(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    const base64 = url.slice(comma + 1);
    const fromBase64 = (
      Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }
    ).fromBase64;
    if (typeof fromBase64 === "function") {
      const bytes = fromBase64(base64);
      return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.arrayBuffer();
}
