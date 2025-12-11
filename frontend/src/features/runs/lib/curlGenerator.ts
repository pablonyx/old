interface HarEntry {
  request: {
    method: string;
    url: string;
    headers?: { name: string; value: string }[];
    postData?: {
      mimeType: string;
      text: string;
    };
  };
}

export function generateCurlCommand(entry: HarEntry): string {
  const { request } = entry;

  // Start with basic curl command
  let curl = `curl '${request.url}'`;

  // Add method if not GET
  if (request.method !== 'GET') {
    curl += ` -X ${request.method}`;
  }

  // Add headers
  request.headers?.forEach(header => {
    // Skip some headers that curl sets automatically
    const skipHeaders = ['host', 'connection', 'content-length'];
    if (!skipHeaders.includes(header.name.toLowerCase())) {
      curl += ` \\\n  -H '${header.name}: ${header.value}'`;
    }
  });

  // Add request body
  if (request.postData?.text) {
    // Escape single quotes in the data
    const escapedData = request.postData.text.replace(/'/g, "'\"'\"'");
    curl += ` \\\n  --data '${escapedData}'`;
  }

  // Add common useful flags
  curl += ` \\\n  --compressed`;

  return curl;
}
