# Gurughantaal (Vasudhaiva) — Business & Legal Launch Checklist

**Last Updated:** 2026-12-09  
**Status:** Requires Business Owner, Legal & Tax Professional Approval in Phase 12

---

| Item | Current App State | Owner / Advisor Action Required | Launch Blocker? |
| --- | --- | --- | --- |
| Legal business name | Placeholder `Vasudhaiva` | Confirm legal entity name (Proprietorship / LLP / Pvt Ltd) | Yes |
| Registered business address | Blank (`NEXT_PUBLIC_BUSINESS_ADDRESS`) | Provide actual registered & dispatch address | Yes |
| Customer support & Grievance Officer | Blank phone/email | Configure `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`, and Consumer Protection (E-Commerce) Rules Grievance Officer details | Yes |
| GST registration & GSTIN | `store_settings.gstin = null`; PDFs labeled **Order Summary & Payment Receipt** | Confirm GST registration threshold/status with CA; if GST-registered, configure GSTIN, HSN codes (e.g., Agarbatti/Dhupbatti), and legal tax invoice template | Yes |
| Product disclosures (Legal Metrology) | Net quantity (`pack_label`), MRP (`mrp_paise`) supported | Verify MRP, net weight/count, manufacturer/packer name, and country of origin on all published SKUs | Yes |
| Shipping serviceability (`shipping_zones`) | Unconfigured (`serviceable: null`) | Configure allowed/blocked PIN-code zones in `store_settings.shipping_zones` | Recommended |
| Return, refund & cancellation rules | Policy pages live (`src/lib/policies.ts`) | Legal review of return window, damaged-goods proof, and refund timelines | Yes |
| Privacy policy & data retention | Anonymization RPC ready (`admin_process_deletion_request`) | Confirm statutory retention period for Indian GST / Income Tax accounting records with CA | Yes |
