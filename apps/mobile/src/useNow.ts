import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Heure actuelle, rafraîchie chaque minute et dès que l'app revient au premier plan. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 60_000);
    const sub = AppState.addEventListener("change", (state) => state === "active" && refresh());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return now;
}
