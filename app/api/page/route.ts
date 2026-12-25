import { route, text } from "@/lib/ai";
import { readPage } from "@/lib/extract";
import { PageError, fetchPage } from "@/lib/safe-fetch";

export const maxDuration = 15;

/** Reads one public page. No AI here. Every refusal comes with a message for the reader. */
export const POST = route(async (body) => {
  try {
    const { url, html } = await fetchPage(text(body.url, 2_000));
    return { page: readPage(url, html) };
  } catch (e) {
    if (e instanceof PageError) return { ok: false, error: e.message };
    throw e;
  }
}, 4_000);
