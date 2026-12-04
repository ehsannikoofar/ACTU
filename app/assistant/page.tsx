import { config } from "@/lib/config";
import { SYNTHETIC_PHOTOS } from "@/lib/demo/cohort";
import { DICTS } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { ITEMS } from "@/lib/pathway/questionnaire";
import { publicView } from "@/lib/avatar/service";
import { currentAvatarSession } from "@/lib/avatar/store";
import { AssistantClient } from "./assistant-client";

export const dynamic = "force-dynamic";

// Agent 3 patient page. Reached only through a single-use link (/a/<token>), which sets the session cookie.
export default async function AssistantPage(props: PageProps<"/assistant">) {
  const full = (await props.searchParams).full === "1";
  const { t } = await getT();
  const session = await currentAvatarSession();
  if (!session) {
    return (
      <div className="stack" style={{ maxWidth: 640 }}>
        <h1>{t("av.noSessionTitle")}</h1>
        <p>{t("av.noSessionBody", { phone: config.actuContactPhone })}</p>
      </div>
    );
  }
  const pick = (d: Record<string, string>) => Object.fromEntries(Object.entries(d).filter(([k]) => k.startsWith("av.") || k.startsWith("photo.")));
  const videoAvailable = Boolean(config.tavus.apiKey && config.tavus.palId && config.publicBaseUrl && config.tavus.llmSharedSecret && config.claude.configured);
  return (
    <div style={full ? undefined : { maxWidth: 1100 }}>
      <AssistantClient
        full={full}
        initial={publicView(session)}
        dicts={{ en: pick(DICTS.en), fr: pick(DICTS.fr) }}
        photos={[...SYNTHETIC_PHOTOS]}
        videoAvailable={videoAvailable}
        total={ITEMS.filter((i) => i.required && !i.enableWhen && i.id !== "photo_sent").length}
      />
    </div>
  );
}
