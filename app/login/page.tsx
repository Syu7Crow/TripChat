import { Suspense } from "react";
import LoginScreen from "@/components/login/LoginScreen";

export default function LoginPage() {
  // useSearchParams(?next=)を使うため Suspense で包む
  return (
    <Suspense fallback={null}>
      <LoginScreen />
    </Suspense>
  );
}
