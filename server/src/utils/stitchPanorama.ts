import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { imageSize } from "./imageSize";

export function isFullSphere(width: number, height: number) {
  if (width < 1000 || height < 1) return false;
  const ratio = width / height;
  return ratio >= 1.9 && ratio <= 2.1;
}

function stitchMessage(code: number, stderr: string) {
  if (/No module named ['"]cv2['"]|OpenCV is not installed/i.test(stderr)) {
    return "Panorama stitching needs OpenCV. On the server run: python -m pip install opencv-python-headless";
  }
  if (code === 2) {
    return "These photos do not overlap enough to stitch. Retake them slowly, keeping part of the previous view in each shot.";
  }
  if (code === 3) {
    return "The photos overlapped too little to make a usable view. Retake them slowly, keeping part of the previous view in each shot.";
  }
  const line = stderr.split(/\r?\n/).find((item) => item.trim() && !item.includes("Traceback") && !item.trim().startsWith("File "));
  return line?.trim() || "The photos could not be stitched. Retake the room with more overlap.";
}

function readPartial(stdout: string) {
  const line = stdout.trim().split(/\r?\n/).find((item) => item.trim().startsWith("{"));
  if (!line) return false;
  try {
    return Boolean(JSON.parse(line).partial);
  } catch {
    return false;
  }
}

function runPython(script: string, args: string[]) {
  return new Promise<{ code: number; stderr: string; stdout: string }>((resolve) => {
    const child = spawn(process.env.STITCH_PYTHON || "python", [script, ...args], { windowsHide: true });
    let stderr = "";
    let stdout = "";
    const timer = setTimeout(() => child.kill(), 120000);
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stderr: error.message, stdout });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stderr: stderr.trim().slice(0, 500), stdout });
    });
  });
}

export async function stitchCaptures(photos: Buffer[]): Promise<{ panorama: Buffer; thumbnail: Buffer; partial: boolean } | { error: string; unavailable?: boolean }> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "renta-stitch-"));
  try {
    const inputs: string[] = [];
    for (let index = 0; index < photos.length; index += 1) {
      const file = path.join(dir, `${index}.jpg`);
      await fs.promises.writeFile(file, photos[index]);
      inputs.push(file);
    }
    const panoramaPath = path.join(dir, "panorama.jpg");
    const thumbPath = path.join(dir, "thumb.jpg");
    const script = path.resolve(__dirname, "../../scripts/stitch_panorama.py");
    const result = await runPython(script, [panoramaPath, thumbPath, ...inputs]);
    if (result.code !== 0) {
      const error = stitchMessage(result.code, result.stderr);
      return { error, unavailable: result.code === 4 || /OpenCV is not installed|ENOENT/i.test(result.stderr) };
    }
    const panorama = await fs.promises.readFile(panoramaPath);
    const thumbnail = await fs.promises.readFile(thumbPath);
    const size = imageSize(panorama, "image/jpeg");
    if (!size) return { error: stitchMessage(3, "") };
    return { panorama, thumbnail, partial: readPartial(result.stdout) };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
