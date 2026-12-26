import { createHash } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type Storage = { name: "cloudinary" | "r2" | "s3"; upload(key: string, body: Buffer, type: string): Promise<string> };
type Env = Record<string, string | undefined>;

/** O tipo vem dos primeiros bytes do arquivo, nunca do cabeçalho enviado pelo cliente. */
export function sniff(b: Buffer): { type: string; ext: string } | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { type: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: "image/png", ext: "png" };
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
}

function cloudinary(env: Env): Storage | null {
  let cloud = env.CLOUDINARY_CLOUD_NAME, apiKey = env.CLOUDINARY_API_KEY, secret = env.CLOUDINARY_API_SECRET;
  if (env.CLOUDINARY_URL) { // cloudinary://chave:segredo@nuvem
    const u = new URL(env.CLOUDINARY_URL);
    [cloud, apiKey, secret] = [u.hostname, decodeURIComponent(u.username), decodeURIComponent(u.password)];
  }
  if (!cloud || !apiKey || !secret) return null;
  return {
    name: "cloudinary",
    async upload(key, body, type) {
      const publicId = key.replace(/\.\w+$/, "");
      const timestamp = String(Math.floor(Date.now() / 1000));
      // assinatura: parâmetros em ordem alfabética + segredo
      const signature = createHash("sha1").update(`public_id=${publicId}&timestamp=${timestamp}${secret}`).digest("hex");
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(body)], { type }));
      for (const [k, v] of Object.entries({ public_id: publicId, timestamp, signature, api_key: apiKey! })) form.set(k, v);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body: form, signal: AbortSignal.timeout(25_000) });
      const json: any = await res.json();
      if (!res.ok) throw new Error(`Cloudinary ${res.status}: ${json.error?.message}`);
      // f_auto,q_auto: o CDN entrega o formato e a qualidade ideais para cada navegador
      return String(json.secure_url).replace("/upload/", "/upload/f_auto,q_auto/");
    },
  };
}

function bucket(name: "r2" | "s3", client: () => S3Client, Bucket: string, publicUrl: string): Storage {
  const s3 = client();
  return {
    name,
    async upload(Key, Body, ContentType) {
      // a chave contém o hash do conteúdo, então o CDN pode guardar para sempre
      await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType, CacheControl: "public, max-age=31536000, immutable" }),
        { abortSignal: AbortSignal.timeout(25_000) });
      return `${publicUrl.replace(/\/$/, "")}/${Key}`;
    },
  };
}

function r2(env: Env): Storage | null {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: b, R2_PUBLIC_URL: url } = env;
  if (!account || !accessKeyId || !secretAccessKey || !b || !url) return null;
  return bucket("r2", () => new S3Client({
    region: "auto", endpoint: `https://${account}.r2.cloudflarestorage.com`, credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
  }), b, url);
}

/** Credenciais vêm da cadeia padrão da AWS (variáveis de ambiente ou papel IAM). */
function s3(env: Env): Storage | null {
  const { S3_BUCKET: b, S3_PUBLIC_URL: url, AWS_REGION: region } = env;
  if (!b || !url) return null;
  return bucket("s3", () => new S3Client({ region: region || "us-east-1" }), b, url);
}

/** Usa o que estiver configurado (Cloudinary, R2, S3, nesta ordem). `STORAGE_PROVIDER` força um deles. */
export function detectStorage(env: Env = process.env): Storage | null {
  const all = { cloudinary, r2, s3 };
  const forced = env.STORAGE_PROVIDER as keyof typeof all | "" | undefined;
  if (forced) {
    const found = all[forced]?.(env);
    if (!found) throw new Error(`STORAGE_PROVIDER=${forced}: valor desconhecido ou faltam variáveis`);
    return found;
  }
  return cloudinary(env) ?? r2(env) ?? s3(env);
}
