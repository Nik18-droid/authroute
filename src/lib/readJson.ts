// Reads an API response as JSON. If the server sent something else (for example a web page
// because the backend is not running), it throws a plain message instead of a JSON parse error.
export async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `The backend did not answer (HTTP ${res.status}, received a web page instead of data). The server may have failed to start. Restart the preview and check the server logs.`
    );
  }
}
