import { startPreview } from "../../scripts/serve.mjs";

// Keep the test server in this process. Shell-managed child processes can
// outlive the runner on Windows and leave a previous snapshot on the port.
export default async function setup(config) {
  const port = Number(new URL(config.projects[0].use.baseURL).port);
  const server = await startPreview(port);
  return () => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
