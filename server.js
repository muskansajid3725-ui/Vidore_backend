import "dotenv/config";
import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.YOUTUBE_API_KEY || "";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

function getYouTubeId(raw) {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error("একটি সঠিক YouTube URL দিন।");
  let u;
  try { u = new URL(raw); } catch { throw new Error("URLটি সঠিক নয়।"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("শুধু HTTP/HTTPS URL গ্রহণযোগ্য।");
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  let id = null;
  if (host === "youtu.be") id = u.pathname.split("/").filter(Boolean)[0] || null;
  else if (["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const p = u.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(p[0])) id = p[1] || null;
    }
  } else throw new Error("এটি YouTube লিংক নয়।");
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("YouTube ভিডিও ID শনাক্ত করা যায়নি।");
  return id;
}

app.get("/api/health", (_req, res) => res.json({ ok: true, youtubeConfigured: Boolean(API_KEY) }));

app.post("/api/youtube/resolve", async (req, res) => {
  try {
    const videoId = getYouTubeId(req.body?.url);
    if (!API_KEY) return res.status(503).json({
      ok: false, code: "YOUTUBE_API_KEY_MISSING",
      message: "YouTube API key সেট করা হয়নি। .env ফাইলে YOUTUBE_API_KEY যোগ করুন।"
    });

    const apiUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    apiUrl.searchParams.set("part", "snippet,contentDetails,status");
    apiUrl.searchParams.set("id", videoId);
    apiUrl.searchParams.set("key", API_KEY);

    const upstream = await fetch(apiUrl, { signal: AbortSignal.timeout(10000) });
    const payload = await upstream.json();
    if (!upstream.ok) return res.status(502).json({
      ok: false, message: payload?.error?.message || "YouTube API থেকে তথ্য পাওয়া যায়নি।"
    });
    if (!payload.items?.length) return res.status(404).json({
      ok: false, message: "ভিডিওটি পাওয়া যায়নি, private হতে পারে, অথবা মুছে ফেলা হয়েছে।"
    });

    const video = payload.items[0];
    res.json({
      ok: true, platform: "youtube", videoId,
      title: video.snippet?.title || "Untitled video",
      channelTitle: video.snippet?.channelTitle || "",
      description: video.snippet?.description || "",
      thumbnails: video.snippet?.thumbnails || {},
      duration: video.contentDetails?.duration || null,
      privacyStatus: video.status?.privacyStatus || null,
      download: {
        available: false,
        message: "YouTube Data API ভিডিও ফাইল বা download URL দেয় না। ভিডিওর মালিকের অনুমতি ও YouTube-এর অনুমোদিত download পদ্ধতি ব্যবহার করতে হবে।"
      }
    });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message });
  }
});

app.listen(PORT, () => console.log(`VIDORA running at http://localhost:${PORT}`));
