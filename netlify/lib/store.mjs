// Storage wrapper. On Netlify it uses Netlify Blobs (no setup needed).
// For local testing, set LOCAL_STORE_DIR to save JSON files in a folder instead.
import fs from "node:fs/promises";
import path from "node:path";

export async function openStore() {
  if (process.env.LOCAL_STORE_DIR) return fileStore(process.env.LOCAL_STORE_DIR);
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name: "tms-revision", consistency: "strong" });
  return {
    getJSON: key => s.get(key, { type: "json" }),
    setJSON: (key, value) => s.setJSON(key, value),
    delete: key => s.delete(key),
    async list(prefix) {
      const keys = [];
      for await (const page of s.list({ prefix, paginate: true })) keys.push(...page.blobs.map(b => b.key));
      return keys;
    }
  };
}

function fileStore(dir) {
  const file = key => path.join(dir, encodeURIComponent(key) + ".json");
  return {
    async getJSON(key) {
      try { return JSON.parse(await fs.readFile(file(key), "utf8")); } catch { return null; }
    },
    async setJSON(key, value) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file(key), JSON.stringify(value));
    },
    async delete(key) { await fs.rm(file(key), { force: true }); },
    async list(prefix) {
      try {
        const names = await fs.readdir(dir);
        return names.map(n => decodeURIComponent(n.replace(/\.json$/, ""))).filter(k => k.startsWith(prefix));
      } catch { return []; }
    }
  };
}
