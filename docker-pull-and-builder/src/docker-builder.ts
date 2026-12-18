import path from "path";
import fs from "fs";
import { uploadFile } from "./aws";
import { broadcastLog } from "./websocketServer";
import pgClient from "./db";
import { execFile, spawn } from "child_process"

const BUILDER_UID = Number(process.env.BUILDER_UID || 1001);

function normalizeRootDirectory(rootDirectory: string): string {
    return (rootDirectory || ".")
        .trim()
        .replace(/^\.\/+/, "")
        .replace(/\/+$/, "");
}

export async function buildProject(id: string,rootDirectory: string, installCommand: string, buildCommand: string,envVarsArray?: { key: string, value: string }[]) {
    const outputBasePath = process.env.OUTPUT_BASE_PATH || path.resolve("output");
    const projectPath = path.join(outputBasePath, id);
    const cleanedRoot = normalizeRootDirectory(rootDirectory);
    let logsList = ""

    async function log(msg: string) {
        logsList += msg + "\n";
        console.log(msg);
        broadcastLog(id, msg);
        await new Promise(resolve => {
            // Wait for 1.5 second to let logs react frontend
            setTimeout(() => {
                resolve(null);
            }, 1500);
        });
    }

    function sanitizeLogs(logs:string): string {
        if (typeof logs !== "string") return "";
        // Remove null bytes
        let cleaned = logs.replace(/\x00/g, "");
        // Optionally remove other non-printable ASCII (0x01-0x1F), except \n and \t
        cleaned = cleaned.replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
        return cleaned;
    }


    try {
        await new Promise(resolve => {
            // Wait for 1 second to ensure Docker is ready
            setTimeout(() => {
                log("Docker is ready");
                resolve(null);
            }, 2000);
        });
        const packageJsonPath = cleanedRoot
            ? path.join(projectPath, cleanedRoot, "package.json")
            : path.join(projectPath, "package.json");
        if (!fs.existsSync(packageJsonPath)) {
            throw new Error(
                `package.json not found at ${packageJsonPath}. Check OUTPUT_BASE_PATH bind mount (host files must be under ${projectPath}).`
            );
        }

        // Cloudflare Containers have no Docker daemon, so the user's build runs as the
        // unprivileged "builder" user with a clean env: it cannot read our R2/DB secrets.
        log("Starting build...");
        const buildEnv: Record<string, string | undefined> = {
            PATH: process.env.PATH,
            HOME: "/home/builder",
            CI: "1",
        };
        for (const { key, value } of envVarsArray ?? []) buildEnv[key] = value;
        const statusCode = await new Promise<number>((resolve, reject) => {
            execFile("chown", ["-R", `${BUILDER_UID}:${BUILDER_UID}`, projectPath], (err) => {
                if (err) return reject(err);
                const child = spawn("bash", ["-c", `${installCommand} && ${buildCommand}`], {
                    cwd: cleanedRoot ? path.join(projectPath, cleanedRoot) : projectPath,
                    uid: BUILDER_UID,
                    gid: BUILDER_UID,
                    env: buildEnv,
                });
                child.stdout.on("data", (chunk: Buffer) => log(chunk.toString()));
                child.stderr.on("data", (chunk: Buffer) => log(chunk.toString()));
                child.on("error", reject);
                child.on("close", (code) => resolve(code ?? 1));
            });
        });

        if (statusCode !== 0) {
            log(`Build failed with status code ${statusCode}`);
            throw new Error(`Build failed with code ${statusCode}`);
        }

        log("Build successful");

        // let all these be prineted on frontend via websockets
        await new Promise((resolve) => setTimeout(resolve, 5000))
        return "Build successful";
    } catch (error) {
        log(`Build error: ${error}`);
        throw error;
    }finally{
        //save logs in database
        logsList = sanitizeLogs(logsList);
        await pgClient.query(`UPDATE "Project" SET logs = $1 WHERE id = $2`, [logsList, id]);
    }
}

export async function copyFinalDist(
  id: string,
  rootDirectory: string,
  outputDirectory: string
): Promise<number> {
  const cleanedRoot = normalizeRootDirectory(rootDirectory);
  const folderPath = path.resolve(
    "output",
    id,
    cleanedRoot || ".",
    outputDirectory
  );

  try {
    if (!fs.existsSync(folderPath)) {
      throw new Error(`Build output directory not found at ${folderPath}`);
    }

    const allFiles = getAllFiles(folderPath);

    let totalBytes = 0;

    await Promise.all(
      allFiles.map(async (file) => {
        const stat = await fs.promises.stat(file);
        totalBytes += stat.size;

        const s3Key = `dist/${id}/` + file.slice(folderPath.length + 1);
        await uploadFile(s3Key, file);
      })
    );

    console.log(`✅ Uploaded ${allFiles.length} files (${totalBytes} bytes)`);
    return totalBytes; 
  } catch (error) {
    console.error("Upload failed:", error);
    throw error;
  }
}

function getAllFiles(folderPath: string): string[] {
    let allPaths: string[] = [];

    if (!fs.existsSync(folderPath)) {
        return allPaths;
    }

    const allFilesAndFolders = fs.readdirSync(folderPath);
    allFilesAndFolders.forEach(file => {
        const fullFilePath = path.join(folderPath, file);
        if (fs.statSync(fullFilePath).isDirectory()) {
            allPaths = allPaths.concat(getAllFiles(fullFilePath));
        } else {
            allPaths.push(fullFilePath);
        }
    });

    return allPaths;
}
