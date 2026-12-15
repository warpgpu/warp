// What can run on a machine. Each setup is a public image and the port it serves.
export type SetupId = "jupyter" | "desktop" | "comfyui" | "openwebui" | "ssh" | "custom";

export interface Setup {
  id: SetupId;
  name: string;
  image: string;
  port: number;
  blurb: string;
}

export const SETUPS: Setup[] = [
  { id: "jupyter", name: "Jupyter", image: "quay.io/jupyter/pytorch-notebook:cuda12-latest", port: 8888, blurb: "JupyterLab with PyTorch and CUDA 12." },
  { id: "desktop", name: "Linux desktop", image: "lscr.io/linuxserver/webtop:ubuntu-xfce", port: 3000, blurb: "An Ubuntu XFCE desktop in your browser." },
  { id: "comfyui", name: "ComfyUI", image: "yanwk/comfyui-boot:cu128-slim", port: 8188, blurb: "Node-based image generation. Downloads itself on first start." },
  { id: "openwebui", name: "Open WebUI", image: "ghcr.io/open-webui/open-webui:ollama", port: 8080, blurb: "Chat with open models through Ollama." },
  { id: "ssh", name: "Ubuntu SSH", image: "nvidia/cuda:12.4.1-runtime-ubuntu22.04", port: 22, blurb: "A bare Ubuntu box. You bring the public key." },
  { id: "custom", name: "Your Docker image", image: "", port: 0, blurb: "Any public image. Tell us the port it serves." },
];

export const setupById = (id: string) => SETUPS.find((s) => s.id === id) ?? null;

const IMAGE_RE = /^[a-z0-9]+([._\/-][a-z0-9]+)*(:[A-Za-z0-9._-]{1,128})?(@sha256:[a-f0-9]{64})?$/;
const SSH_KEY_RE = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521) [A-Za-z0-9+\/=]{40,800}( [A-Za-z0-9@._+:-]{1,100})?$/;

export function validImage(image: string): boolean {
  return image.length <= 200 && IMAGE_RE.test(image.replace(/^(docker\.io|ghcr\.io|quay\.io|lscr\.io|nvcr\.io)\//, "x/"));
}
export function validSshKey(key: string): boolean {
  return SSH_KEY_RE.test(key.trim());
}

/**
 * A custom image is the renter's own code: it can use the GPU from the moment
 * its container runs and simply not answer its port, so it is billed from when
 * the provider reports it running. The setups we ship are billed from when
 * they answer.
 */
export const needsHttpProbe = (setup: SetupId) => setup !== "custom";
