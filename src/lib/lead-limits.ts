export type LeadType = "fresh" | "bt";

type ExistingLead = {
  notes: string | null;
  status: string | null;
  lead_number?: string | null;
  bank_id?: string | null;
};

export function leadTypeFromNotes(notes: string | null | undefined): LeadType {
  const text = notes || "";
  if (text.includes("BT_APPLY") || text.includes("BT_LEAD")) return "bt";
  return "fresh";
}

export function isLeadRecord(lead: Pick<ExistingLead, "notes" | "lead_number" | "bank_id">) {
  const text = lead.notes || "";
  return Boolean(
    lead.lead_number ||
      lead.bank_id ||
      text.includes("FRESH_LEAD") ||
      text.includes("BT_LEAD") ||
      text.includes("BT_APPLY"),
  );
}

export function leadTypeLabel(type: LeadType) {
  return type === "bt" ? "BT" : "Fresh";
}

export function getLeadCreationLimitMessage(leads: ExistingLead[], requestedType: LeadType) {
  const activeLeads = leads.filter((lead) => lead.status !== "disbursed" && isLeadRecord(lead));
  const hasFreshLead = activeLeads.some((lead) => leadTypeFromNotes(lead.notes) === "fresh");
  const hasBtLead = activeLeads.some((lead) => leadTypeFromNotes(lead.notes) === "bt");

  if (requestedType === "fresh" && hasFreshLead) {
    return "You already have one active Fresh lead. You can create another Fresh lead only after the existing Fresh lead is marked disbursed.";
  }

  if (requestedType === "bt" && hasBtLead) {
    return "You already have one active BT lead. You can create another BT lead only after the existing BT lead is marked disbursed.";
  }

  if (activeLeads.length >= 2 || (hasFreshLead && hasBtLead)) {
    return "You already have two active leads. You can create a new lead only after one existing lead is marked disbursed.";
  }

  return null;
}

export async function checkLeadCreationLimit(
  supabaseClient: any,
  userId: string,
  requestedType: LeadType,
) {
  const { data, error } = await supabaseClient
    .from("loan_applications")
    .select("notes, status, lead_number, bank_id")
    .eq("user_id", userId)
    .neq("status", "disbursed");

  if (error) throw error;
  return getLeadCreationLimitMessage((data as ExistingLead[] | null) ?? [], requestedType);
}
