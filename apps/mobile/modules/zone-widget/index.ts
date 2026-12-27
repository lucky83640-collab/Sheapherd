import { requireOptionalNativeModule } from "expo";

interface ZoneWidgetNative {
  isEnabled(): Promise<boolean>;
  enable(): Promise<void>;
  disable(): Promise<void>;
  update(lat: number, lng: number, accuracy: number, timestampMs: number): Promise<void>;
}

/** null sur Android et dans Expo Go, où le widget n'existe pas. */
export const ZoneWidget = requireOptionalNativeModule<ZoneWidgetNative>("ZoneWidget");
