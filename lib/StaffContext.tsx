"use client";

import { createContext, useContext } from "react";

export const StaffContext = createContext<{ isSuperAdmin: boolean }>({ isSuperAdmin: false });
export const useStaff = () => useContext(StaffContext);