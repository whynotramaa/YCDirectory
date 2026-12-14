import { Suspense } from "react";
import { ChatApp } from "@/components/chat/ChatApp";

export default function Page() {
  return <Suspense><ChatApp /></Suspense>;
}
