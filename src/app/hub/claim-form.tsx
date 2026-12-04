import { HandleField } from "@/components/hub/handle-field";
import { buttonVariants } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site";

// A plain GET form to pitchype.com's sign-up, so it works before JavaScript
// loads: /signup?role=influencer&handle=<handle>. Sign-up checks the handle
// again and reserves it.
export function ClaimForm() {
  return (
    <form action={`${SITE_URL}/signup`} method="get" className="mt-8">
      <input type="hidden" name="role" value="influencer" />
      <HandleField
        label="Pick your handle"
        required
        action={
          <button
            type="submit"
            className={buttonVariants({ size: "lg", className: "shrink-0" })}
          >
            Claim it
          </button>
        }
      />
    </form>
  );
}
