
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

function getYouTubeId(raw) {
  if (typeof raw !== "string" || raw.length > 2048) {
    throw new Error("একটি সঠিক YouTube URL দিন।");
  }

  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("URLটি সঠিক নয়।");
  }

  if (!["http:", "https:"].includes(u.protocol)) {
    throw new Error("শুধু HTTP/HTTPS URL গ্রহণযোগ্য।");
  }

  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  let id = null;

  if (host === "youtu.be") {
    id = u.pathname.split("/").filter(Boolean)[0] || null;
  } else if (
    ["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)
  ) {
    if (u.pathname === "/watch") {
      id = u.searchParams.get("v");
    } else {
      const p = u.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(p[0])) {
        id = p[1] || null;
      }
    }
  } else {
    throw new Error("এটি YouTube লিংক নয়।");
  }

  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
    throw new Error("YouTube ভিডিও ID শনাক্ত করা যায়নি।");
  }

  return id;
}

// Backend health check
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    youtubeConfigured: false,
    youtubeMode: "oembed-no-api-key"
  });
});

// YouTube information using public oEmbed
async function resolveYouTube(url) {
  const videoId = getYouTubeId(url);

  const canonicalUrl =
    `https://www.youtube.com/watch?v=${videoId}`;

  const oEmbedUrl =
    "https://www.youtube.com/oembed?format=json&url=" +
    encodeURIComponent(canonicalUrl);

  const response = await fetch(oEmbedUrl, {
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error("ভিডিওর তথ্য পাওয়া যায়নি। ভিডিওটি private, unavailable অথবা unsupported হতে পারে।");
  }

  const data = await response.json();

  const thumbnail = data.thumbnail_url || "";

  return {
    ok: true,
    platform: "youtube",
    videoId,
    title: data.title || "Untitled video",
    channelTitle: data.author_name || "",
    description: "",
    thumbnail,
    thumbnails: {
      default: { url: thumbnail },
      medium: { url: thumbnail },
      high: { url: thumbnail }
    },
    duration: null,
    privacyStatus: null,
    embedUrl: `https://www.youtube.com/embed/${videoId}`,
    originalUrl: canonicalUrl,
    download: {
      available: false,
      message: "YouTube oEmbed ভিডিও ফাইল বা download URL দেয় না।"
    }
  };
}

// GET endpoint
app.get("/api/youtube", async (req, res) => {
  try {
    const result = await resolveYouTube(req.query.url);
    res.json(result);
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    });
  }
});

// POST endpoint - supports existing frontend requests
app.post("/api/youtube/resolve", async (req, res) => {
  try {
    const result = await resolveYouTube(req.body?.url);
    res.json(result);
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    });
  }
});

app.use((req, res) => {
  res.status(404).json({
    ok: false,
    message: "API endpoint not found"
  });
});

app.listen(PORT, () => {
  console.log(`VIDORA running on port ${PORT}`);
});
