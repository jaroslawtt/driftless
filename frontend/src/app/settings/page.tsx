import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { SettingsPage } from "~/_pages/settings/settings";

const metadata = {
  title: `Settings · ${PRODUCT_NAME}`,
} satisfies Metadata;

export { metadata };
export default SettingsPage;
