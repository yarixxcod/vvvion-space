import { BookOpen, Compass, HardDrive, MessageCircle, MonitorSmartphone, Newspaper, Shield, ShoppingBag, UserRound, Wallet } from "lucide-react";
import type { CircleTab } from "@/lib/places";

export const sectionIcons = {
  chat: MessageCircle,
  feed: Newspaper,
  play: BookOpen,
  services: Compass,
  disk: HardDrive,
  bank: Wallet,
  shop: ShoppingBag,
  apps: MonitorSmartphone,
  profile: UserRound,
  admin: Shield,
} satisfies Record<CircleTab, typeof MessageCircle>;
