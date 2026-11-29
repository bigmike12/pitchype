// The home page's questions and answers: shown by the FAQ section, repeated in
// its FAQPage markup and in /llms.txt, so all three say the same thing. Four
// only: the home page is a front door, and each audience page has its own.
//
// Keep answers short and true. No legal promises; refund and cancellation
// rules belong in the Terms, not here.
import { BUSINESS_FEE_BPS, INFLUENCER_FEE_BPS, formatRate } from "./fees.ts";

export type FaqItem = { question: string; answer: string };

const businessFee = formatRate(BUSINESS_FEE_BPS);
const creatorFee = formatRate(INFLUENCER_FEE_BPS);

export const HOME_FAQ: FaqItem[] = [
  {
    question: "What is Pitchype?",
    answer:
      "A marketplace where businesses hire micro and nano creators for paid social media work. Businesses post campaigns and message creators from their profiles. The payment is held in escrow until the work is approved or 7 days pass. Pitchype is starting in Nigeria.",
  },
  {
    question: "How does escrow work?",
    answer: `When a business hires a creator, it pays the agreed price plus a ${businessFee} service fee up front. Pitchype holds the agreed price until the business accepts the work, or 7 days pass without a reply, then releases it to the creator’s wallet.`,
  },
  {
    question: "What does it cost?",
    answer: `Joining is free and there are no monthly fees. Businesses pay a ${businessFee} service fee on top of the agreed price, and creators pay ${creatorFee} of what they earn.`,
  },
  {
    question: "Do I need a lot of followers to join?",
    answer:
      "No. There’s no follower minimum to join Pitchype. Businesses can set their own requirements on each campaign, and you’ll see why if one isn’t a fit for you yet.",
  },
];
