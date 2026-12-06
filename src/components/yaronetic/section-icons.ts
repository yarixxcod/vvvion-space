import { BookOpen, Compass, HardDrive, Landmark, MessageCircle, MonitorSmartphone, Newspaper, Shield, ShoppingBag } from "lucide-react";
import type { CircleTab } from "@/lib/places";

export const sectionIcons = {
  chat: MessageCircle,
  feed: Newspaper,
  play: BookOpen,
  services: Compass,
  disk: HardDrive,
  bank: Landmark,
  shop: ShoppingBag,
  apps: MonitorSmartphone,
  admin: Shield,
} satisfies Record<CircleTab, typeof MessageCircle>;
