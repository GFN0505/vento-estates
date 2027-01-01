import { brand } from "@vento-estates/config/brand";

export interface SmsSender {
  sendLoginCode(phone: string, code: string): Promise<void>;
}

/** For local work only. Settings refuse it in production. */
export const consoleSms: SmsSender = {
  async sendLoginCode(phone, code) {
    console.log(`[SMS to ${phone}] Your ${brand.displayName} code is ${code}. Do not share it.`);
  },
};
