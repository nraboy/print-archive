/**
 * Draws an STL's thumbnail off the main thread: reading a big mesh takes
 * seconds on a slower machine, and the page would freeze meanwhile.
 */
import { parseStl, renderSnapshot } from "./scene";

export type StlWorkerReply =
  | { png: Blob }
  /** No WebGL in workers here (older Safari): draw on the page instead. */
  | { unsupported: true }
  | { error: string };

const reply = (message: StlWorkerReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<Blob>) => {
  if (!new OffscreenCanvas(1, 1).getContext("webgl2")) {
    return reply({ unsupported: true });
  }
  try {
    const geometry = parseStl(await event.data.arrayBuffer());
    reply({ png: await renderSnapshot(geometry) });
  } catch (error) {
    reply({ error: String(error) });
  }
};
