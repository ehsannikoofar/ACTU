import { config } from "@/lib/config";
import { getT } from "@/lib/i18n/server";

// Friendly page for used, expired or unknown assistant links (no details that could identify anyone).
export default async function LinkProblem(props: PageProps<"/assistant/link">) {
  const { t } = await getT();
  const reason = (await props.searchParams).reason;
  const key = reason === "used" ? "av.linkUsed" : reason === "expired" ? "av.linkExpired" : "av.linkUnknown";
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>{t("av.linkTitle")}</h1>
      <p>{t(key)}</p>
      <p className="notice">{t("av.linkContact", { phone: config.actuContactPhone })}</p>
      <p className="small muted">{t("av.emergency")}</p>
    </div>
  );
}
