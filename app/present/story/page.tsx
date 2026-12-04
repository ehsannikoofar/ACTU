import fs from "node:fs";
import path from "node:path";
import { getT } from "@/lib/i18n/server";
import { PresentClient } from "../present-client";

export const dynamic = "force-dynamic";

// Presenter view for the leadership demo: patient phone and APN screen side by side, one-click scenes.
export default async function Present() {
  const { t } = await getT();
  const hasBackupVideo = fs.existsSync(path.join(process.cwd(), "public", "demo", "kory-backup.mp4"));
  return (
    <div className="stack">
      <h1 className="sr-only">{t("pv.title")}</h1>
      <PresentClient hasBackupVideo={hasBackupVideo} />
    </div>
  );
}
