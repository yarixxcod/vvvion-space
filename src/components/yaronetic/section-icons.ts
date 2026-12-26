import { BookOpen, Compass, HardDrive, MessageCircle, MonitorSmartphone, Newspaper, Shield, ShoppingBag, Wallet } from "lucide-react";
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
  admin: Shield,
} satisfies Record<CircleTab, typeof MessageCircle>;
