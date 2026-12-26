/** メールの送信。テストでは差し替える */
export interface Mailer {
  sendPasswordReset(args: { to: string; url: string }): Promise<void>;
}

/** 手元の開発用。送らずに、リンクをログに出す */
export const consoleMailer: Mailer = {
  async sendPasswordReset({ to, url }) {
    console.log(`[mail] パスワード再設定 ${to}: ${url}`);
  },
};

/**
 * 送信サービスが決まるまでの仮の実装（docs/cloudflare-migration.md の「決めること」）。
 * 送れたように見せず、必ず失敗させてログに残す。
 */
export const unconfiguredMailer: Mailer = {
  async sendPasswordReset() {
    throw new Error('メールの送信サービスが設定されていません');
  },
};
