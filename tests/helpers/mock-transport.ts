import type { WikiHttpRequest, WikiHttpResponse, WikiHttpTransport } from "../../src/api/http-client";

export function mockTransport(
  handler: (request: WikiHttpRequest) => WikiHttpResponse | Promise<WikiHttpResponse>,
): { transport: WikiHttpTransport; requests: WikiHttpRequest[] } {
  const requests: WikiHttpRequest[] = [];
  const transport: WikiHttpTransport = async (request) => {
    requests.push(request);
    return handler(request);
  };
  return { transport, requests };
}
