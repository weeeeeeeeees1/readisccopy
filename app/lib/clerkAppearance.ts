// Shared dark + purple theming for all Clerk-rendered UI (the sign-in card and
// the managed account modal opened from the Relay account menu). Applied both
// on <SignIn> and globally on <ClerkProvider> so nothing opens as a white box.
//
// Note: on a Clerk *development* instance a "Development mode" badge is shown in
// Clerk's managed UI. That indicator is intentional and is not removed here —
// it reflects the environment, not a style choice.

export const clerkAppearance = {
  variables: {
    colorPrimary: "#8a6bff",
    colorBackground: "#1b1a21",
    colorText: "#efeef2",
    colorTextSecondary: "#9b99a6",
    colorInputBackground: "#232230",
    colorInputText: "#efeef2",
    colorNeutral: "#efeef2",
    borderRadius: "12px",
  },
  elements: {
    rootBox: { width: "100%" },
    card: {
      backgroundColor: "#1b1a21",
      border: "1px solid #2b2a35",
      boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
    },
    modalContent: { color: "#efeef2" },
    headerTitle: { color: "#efeef2" },
    headerSubtitle: { color: "#9b99a6" },
    socialButtonsBlockButton: {
      backgroundColor: "#232230",
      border: "1px solid #2b2a35",
      color: "#efeef2",
    },
    dividerLine: { backgroundColor: "#2b2a35" },
    dividerText: { color: "#9b99a6" },
    formFieldLabel: { color: "#efeef2" },
    formFieldInput: {
      backgroundColor: "#232230",
      border: "1px solid #2b2a35",
      color: "#efeef2",
    },
    profileSectionTitleText: { color: "#efeef2" },
    accordionTriggerButton: { color: "#efeef2" },
    navbarButton: { color: "#efeef2" },
    footer: { background: "transparent" },
    footerActionText: { color: "#9b99a6" },
    footerActionLink: { color: "#b98bff" },
  },
};
