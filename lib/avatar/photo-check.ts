// Maya's photo quality check (V3 · C3): is this photo good enough for the APN to review?
// Judges image QUALITY only (focus, light, framing). It never comments on the wound itself: clinical
// findings are Agent 2's job, reviewed by the APN.
import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { BASE, claude } from "@/lib/agents/claude";
import type { PhotoIssue } from "./messages";
import { recordUsage } from "@/lib/usage/claude-usage";

const ISSUES = ["blurry", "too_dark", "glare", "incision_cut_off", "too_far", "too_close", "not_incision"] as const satisfies readonly PhotoIssue[];

const QualitySchema = z.object({
  usable: z.boolean().describe("true if a clinician could assess the whole incision from this photo"),
  issues: z.array(z.enum(ISSUES)).describe("Quality problems, most important first; empty if usable"),
});

const SYSTEM = `You check the QUALITY of a patient's photo of a healing sternotomy (mid-chest) incision before it is sent to their care team.
Judge only whether a clinician could assess the incision from it: in focus, enough light, no strong glare, the whole incision visible top to bottom, reasonable distance.
Do not describe or assess the wound, and do not give medical opinions.
Demonstration images may carry a "SYNTHETIC" watermark: ignore the watermark itself; a clearly drawn incision counts as an incision.`;

export async function checkPhotoQuality(img: { data: string; media: "image/png" | "image/jpeg" | "image/webp" }): Promise<{ usable: boolean; issues: PhotoIssue[] }> {
  const res = await claude().beta.messages.parse({
    ...BASE,
    max_tokens: 800,
    output_config: { effort: "low", format: betaZodOutputFormat(QualitySchema) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: img.media, data: img.data } },
          { type: "text", text: "Is this photo good enough? List any quality issues." },
        ],
      },
    ],
  });
  recordUsage("maya-photo", res.usage, res.model);
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The photo check could not run.");
  const p = res.parsed_output;
  return { usable: p.usable && !p.issues.includes("not_incision"), issues: p.issues };
}
