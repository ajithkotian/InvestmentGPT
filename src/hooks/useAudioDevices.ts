import { useCallback, useEffect, useState } from "react";
import type { AudioDeviceOption } from "@/types/voice";

export interface UseAudioDevicesResult {
  inputDevices: AudioDeviceOption[];
  outputDevices: AudioDeviceOption[];
  permissionState: "unknown" | "granted" | "denied";
  supportsOutputSelection: boolean;
  error: string | null;
  refreshDevices: (requestPermission?: boolean) => Promise<void>;
}

export function useAudioDevices(): UseAudioDevicesResult {
  const [inputDevices, setInputDevices] = useState<AudioDeviceOption[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioDeviceOption[]>([]);
  const [permissionState, setPermissionState] = useState<
    "unknown" | "granted" | "denied"
  >("unknown");
  const [error, setError] = useState<string | null>(null);

  const supportsOutputSelection =
    typeof window !== "undefined" &&
    typeof HTMLMediaElement !== "undefined" &&
    "setSinkId" in HTMLMediaElement.prototype;

  const enumerate = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      setError("Media devices API is not supported in this browser.");
      return;
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs: AudioDeviceOption[] = [];
      const outputs: AudioDeviceOption[] = [];
      let hasLabels = false;

      devices.forEach((device, idx) => {
        if (device.label) hasLabels = true;
        if (device.kind === "audioinput") {
          inputs.push({
            deviceId: device.deviceId,
            label:
              device.label ||
              `Microphone ${inputs.length + 1}${idx === 0 ? " (Default)" : ""}`,
            kind: device.kind,
          });
        } else if (device.kind === "audiooutput") {
          outputs.push({
            deviceId: device.deviceId,
            label:
              device.label ||
              `Speaker / Headphones ${outputs.length + 1}${
                outputs.length === 0 ? " (Default)" : ""
              }`,
            kind: device.kind,
          });
        }
      });

      setInputDevices(inputs);
      setOutputDevices(outputs);
      if (hasLabels) {
        setPermissionState("granted");
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to enumerate audio devices"
      );
    }
  }, []);

  const refreshDevices = useCallback(
    async (requestPermission = false) => {
      if (requestPermission && navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          stream.getTracks().forEach((track) => track.stop());
          setPermissionState("granted");
        } catch (err) {
          setPermissionState("denied");
          setError(
            err instanceof Error
              ? `Microphone permission denied: ${err.message}`
              : "Microphone permission denied."
          );
          return;
        }
      }
      await enumerate();
    },
    [enumerate]
  );

  useEffect(() => {
    enumerate();
    if (!navigator.mediaDevices?.addEventListener) return;
    const handler = () => {
      enumerate();
    };
    navigator.mediaDevices.addEventListener("devicechange", handler);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", handler);
    };
  }, [enumerate]);

  return {
    inputDevices,
    outputDevices,
    permissionState,
    supportsOutputSelection,
    error,
    refreshDevices,
  };
}
