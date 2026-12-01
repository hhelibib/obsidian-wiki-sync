import { requestUrl } from "obsidian";
import type { WikiHttpTransport } from "./http-client";

export const obsidianTransport: WikiHttpTransport = async (request) => {
  try {
    const response = await requestUrl({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.body,
      throw: false,
    });
    return {
      status: response.status,
      json: response.json,
      text: response.text ?? "",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法连接 Wiki.js：${message}`);
  }
};
