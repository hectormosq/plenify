import ProfileView from "./ProfileView";

export default function ProfilePage() {
  return <ProfileView bankEnabled={process.env.BANK_ENABLED === "true"} />;
}
