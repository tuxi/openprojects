const authMessages = {
  "zh-Hans": { logout: "退出登录", logoutFailed: "退出登录失败，请重试。" },
  en: { logout: "Sign out", logoutFailed: "Couldn't sign out. Try again." },
};

export const authCopy = authMessages[navigator.language.startsWith("zh") ? "zh-Hans" : "en"];
