import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function sha1(value) {
  return crypto.createHash("sha1").update(String(value)).digest("hex");
}

export function chapterKey({ pageUrl, title, videoUrl, chapterLabel }) {
  return sha1([pageUrl || "", title || "", videoUrl || "", chapterLabel || ""].join("|")).slice(0, 16);
}

export class ProgressStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = this.read();
  }

  read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return { courseUrl: "", courseTitle: "", chapters: {}, lastRun: null, ...parsed };
    } catch {
      return { courseUrl: "", courseTitle: "", chapters: {}, lastRun: null };
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmp, this.filePath);
  }

  setCourse({ url, title }) {
    this.data.courseUrl = url || this.data.courseUrl;
    this.data.courseTitle = title || this.data.courseTitle;
    this.save();
  }

  isCompleted(key) {
    return Boolean(this.data.chapters[key]?.completedAt);
  }

  markCompleted(key, meta = {}) {
    const now = new Date().toISOString();
    const previous = this.data.chapters[key] || {};
    this.data.chapters[key] = {
      ...previous,
      title: meta.title || previous.title || "",
      url: meta.pageUrl || previous.url || "",
      videoUrl: meta.videoUrl || previous.videoUrl || "",
      completedAt: now,
      watchSeconds: Math.round(meta.duration || previous.watchSeconds || 0)
    };
    this.save();
  }

  markRun(summary) {
    this.data.lastRun = { ...summary, at: new Date().toISOString() };
    this.save();
  }

  summary() {
    const chapters = Object.values(this.data.chapters);
    return {
      courseUrl: this.data.courseUrl,
      courseTitle: this.data.courseTitle,
      completedChapters: chapters.filter((c) => c.completedAt).length,
      chapters,
      lastRun: this.data.lastRun
    };
  }
}
