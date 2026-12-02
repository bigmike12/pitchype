import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";

import { approveCampaignAction, sendBackCampaignAction } from "../actions";

/**
 * The admin's two decisions on a campaign waiting for review: approve it, or
 * send it back with a note the business sees. Shown in the review queue and on
 * the campaign page, so an admin can decide where they read it.
 */
export function CampaignReviewActions({ campaignId }: { campaignId: string }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
      <form action={approveCampaignAction}>
        <input type="hidden" name="campaignId" value={campaignId} />
        <Button type="submit">Approve</Button>
      </form>
      <form
        action={sendBackCampaignAction}
        className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="campaignId" value={campaignId} />
        <TextField
          id={`send-back-${campaignId}`}
          label="Or send back with a note"
          name="note"
          required
          minLength={2}
          maxLength={500}
          className="flex-1"
        />
        <Button type="submit" variant="secondary">
          Send back
        </Button>
      </form>
    </div>
  );
}
