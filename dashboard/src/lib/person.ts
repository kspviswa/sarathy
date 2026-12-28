import { createContext, useContext } from "react";

import type { Person } from "./family";

/** The family member on this device, or null for the owner. */
export const PersonContext = createContext<Person | null>(null);

export const usePerson = () => useContext(PersonContext);
