/**
 * Inquiry Schema Definitions
 * 
 * This file contains Zod schema definitions for inquiry validation and type safety.
 * Zod provides runtime validation and automatic TypeScript type inference.
 */

import { z } from "zod";

/**
 * Base inquiry schema for stored data in Firestore
 * 
 * This schema represents the complete structure of an inquiry document
 * as it exists in the database. All service-specific fields are optional
 * since not every inquiry will have all fields populated.
 * 
 * Used in:
 * - inquiryService.ts for data transformation from Firestore
 * - Type definitions for Inquiry objects
 * - Validation when reading data from database
 */
export const inquirySchema = z.object({
  // Core identification fields
  id: z.string(), 
  createdAt: z.date(), 
  
  // Required user information fields
  name: z.string()
    .min(1, "Name is required")
    .max(100, "Name must be at most 100 characters"),
  affiliation: z.string()
    .min(1, "Affiliation is required")
    .max(200, "Affiliation must be at most 200 characters"),
  designation: z.string()
    .min(1, "Designation is required")
    .max(100, "Designation must be at most 100 characters"),
  
  // New Service Selection Fields
  species: z.enum(["human", "plant", "animal", "microbe-prokaryote", "microbe-eukaryote", "other"]).optional(),
  otherSpecies: z.string().max(100).optional(), // For "other" species specification
  researchOverview: z.string().max(6000).optional(), // Brief overview of research, methods, and required services
  methodologyFileUrl: z.string().optional(), // URL to uploaded methodology/concept note
  sampleCount: z.number().min(1).optional(), // Number of samples
  workflowType: z.enum(["complete-bioinfo", "complete", "individual"]).optional(), // Workflow selection for laboratory services
  // Structured details for Bioinformatics Analysis requests
  bioinformaticsDetails: z.record(z.string(), z.any()).optional(),
  bioinfoOptions: z.array(z.enum([
    "whole-genome-assembly",
    "metabarcoding-downstream",
    "metabarcoding-preprocessing",
    "transcriptomics",
    "phylogenetics",
    "whole-genome-assembly-annotation",
    // Legacy support for backward compatibility
    "dna-extraction",
    "quantification",
    "library-preparation",
    "sequencing",
    "bioinformatics-analysis",
    "genome-assembly",
    "metabarcoding",
    "pre-processing",
    "assembly-annotation",
  ])).optional(),
  individualAssayDetails: z.string().max(500).optional(), // Details for individual assay
  
  // Retail Sales specific fields
  retailItems: z.array(z.string()).optional(), // List of retail items requested
  retailItemDetails: z.record(z.string(), z.string()).optional(), // Detailed amounts for each retail item
  
  // Laboratory Service specific fields (legacy - keeping for backward compatibility)
  workflows: z.array(z.enum([
    "dna-extraction",     
    "sequencing",         
    "pcr-amplification",  
    "bioinformatics",     
    "quantification",     
    "complete-workflow"   
  ])).optional(), 
  
  additionalInfo: z.string()
    .max(1000, "Additional information must be at most 1000 characters")
    .optional(), 
  
  // Research and Collaboration Service fields (legacy)
  projectBackground: z.string()
    .max(2000, "Project background must be at most 2000 characters")
    .optional(), 
  
  projectBudget: z.string()
    .max(50, "Project budget must be at most 50 characters")
    .optional(),

  // Research and Collaboration - New fields
  molecularServicesBudget: z.string().max(200, "Budget must be at most 200 characters").optional(),
  plannedSampleCount: z.string().regex(/^\d*$/, "Planned sample count must contain numbers only").max(20, "Planned sample count must be at most 20 digits").optional(),
  
  // Training Service specific fields
  specificTrainingNeed: z.string()
    .max(500, "Specific training need must be at most 500 characters")
    .optional(), 
  
  targetTrainingDate: z.string().optional(), 

  trainingPrograms: z.array(z.string()).optional(),
  
  numberOfParticipants: z.number()
    .min(1, "Number of participants must be at least 1")
    .optional(),
  
  // System status fields
  isApproved: z.boolean().default(false),         
  status: z.enum(['Pending', 'Approved Client', 'Quotation Only', 'Ongoing Quotation', 'Service Not Offered', 'Cancelled']),
  email: z.string().email("Invalid email address").optional(), 
});

/**
 * Form validation schema for inquiry submission
 * 
 * This schema is used specifically for validating form data when users
 * submit new inquiries. It includes the service type field and has
 * conditional validation rules based on the selected service.
 * 
 * Used in:
 * - Public inquiry submission forms
 * - Form validation hooks (useForm with zodResolver)
 * - inquiryActions.ts for server-side validation
 * - Form component prop types
 */
export const inquiryFormSchema = inquirySchema
  .omit({ 
    id: true,         // ID is not provided by user, set by server
    createdAt: true,  // Set by server
    isApproved: true, // Set by server
    status: true,     // Set by server
  })
  .extend({
    // Add service type selection (required for form submissions)
    service: z.enum(["laboratory", "bioinformatics", "equipment", "retail", "research", "training"], {
      required_error: "Service selection is required",
    }),
  })
  // Conditional validation: Species is required for laboratory services
  .refine((data) => {
    if (data.service === "laboratory") {
      return data.species && data.species.length > 0;
    }
    return true;
  }, {
    message: "Please select a species",
    path: ["species"],
  })
  // Conditional validation: Other species details required when "other" is selected
  .refine((data) => {
    if (data.species === "other") {
      return data.otherSpecies && data.otherSpecies.trim().length > 0;
    }
    return true;
  }, {
    message: "Please specify the species",
    path: ["otherSpecies"],
  })
  // Conditional validation: Research overview required for lab services
  .refine((data) => {
    if (data.service === "laboratory") {
      return data.researchOverview && data.researchOverview.trim().length > 0;
    }
    return true;
  }, {
    message: "Brief overview of research is required",
    path: ["researchOverview"],
  })
  // Conditional validation: Bioinformatics service requires overview/objectives text
  .refine((data) => {
    if (data.service === "bioinformatics") {
      const overview = (data.bioinformaticsDetails as Record<string, unknown> | undefined)?.overviewObjectives;
      return typeof overview === "string" && overview.trim().length > 0;
    }
    return true;
  }, {
    message: "Overview of research and objectives is required",
    path: ["bioinformaticsDetails"],
  })
  // Conditional validation: Sample count required for lab services
  .refine((data) => {
    if (data.service === "laboratory") {
      return data.sampleCount && data.sampleCount > 0;
    }
    return true;
  }, {
    message: "Please enter the number of samples",
    path: ["sampleCount"],
  })
  // Conditional validation: Workflow type required for lab services
  .refine((data) => {
    if (data.service === "laboratory") {
      return data.workflowType && data.workflowType.length > 0;
    }
    return true;
  }, {
    message: "Please select a workflow type",
    path: ["workflowType"],
  })
  // Conditional validation: Retail service requires at least one item selected
  .refine((data) => {
    if (data.service === "retail") {
      return data.retailItems && data.retailItems.length > 0;
    }
    return true;
  }, {
    message: "Please select at least one item",
    path: ["retailItems"],
  })
  // Conditional validation: Individual assay details required when workflow type is "individual"
  .refine((data) => {
    if (data.workflowType === "individual") {
      return data.individualAssayDetails && data.individualAssayDetails.trim().length > 0;
    }
    return true;
  }, {
    message: "Please specify the individual assay details (e.g., DNA Extraction, PCR, etc.)",
    path: ["individualAssayDetails"],
  })
  // Conditional validation: At least one bioinformatics analysis is required for complete-bioinfo workflow
  .refine((data) => {
    if (data.workflowType === "complete-bioinfo") {
      // Check the new modal field (serviceTypes) first, then fall back to legacy bioinfoOptions
      const serviceTypes = (data.bioinformaticsDetails as Record<string, unknown> | undefined)?.serviceTypes;
      const hasServiceTypes = Array.isArray(serviceTypes) && serviceTypes.length > 0;
      const hasBioinfoOptions = !!data.bioinfoOptions && data.bioinfoOptions.length > 0;
      return hasServiceTypes || hasBioinfoOptions;
    }
    return true;
  }, {
    message: "Please select at least one bioinformatics analysis option",
    path: ["bioinfoOptions"],
  })
  // Conditional validation: Research service requires overview/objectives/scope
  .refine((data) => {
    if (data.service === "research") {
      return data.researchOverview && data.researchOverview.trim().length > 0;
    }
    return true; // Valid for non-research services
  }, {
    message: "Overview of research, objectives, and scope of collaboration is required",
    path: ["researchOverview"], 
  })
  // Conditional validation: if planned sample count is provided for research, it must be numeric
  .refine((data) => {
    if (data.service === "research" && data.plannedSampleCount) {
      return /^\d+$/.test(data.plannedSampleCount.trim());
    }
    return true;
  }, {
    message: "Please enter numbers only",
    path: ["plannedSampleCount"],
  })
  // Conditional validation: Training service requires at least one program selected
  .refine((data) => {
    if (data.service === "training") {
      return !!data.trainingPrograms && data.trainingPrograms.length > 0;
    }
    return true;
  }, {
    message: "Please select at least one training program",
    path: ["trainingPrograms"],
  })
  // Conditional validation: Custom details required when Others/Customized is selected
  .refine((data) => {
    if (data.service === "training" && data.trainingPrograms?.includes("others-customized")) {
      return !!data.specificTrainingNeed && data.specificTrainingNeed.trim().length > 0;
    }
    return true;
  }, {
    message: "Please provide specific training needs",
    path: ["specificTrainingNeed"],
  })
  // Conditional validation: Training service requires target date
  .refine((data) => {
    if (data.service === "training") {
      return data.targetTrainingDate && data.targetTrainingDate.trim().length > 0;
    }
    return true;
  }, {
    message: "Target training date is required for training service",
    path: ["targetTrainingDate"],
  })
  // Conditional validation: Training service requires number of participants
  .refine((data) => {
    if (data.service === "training") {
      return data.numberOfParticipants && data.numberOfParticipants > 0;
    }
    return true;
  }, {
    message: "Number of participants is required for training service",
    path: ["numberOfParticipants"],
  });

/**
 * Update schema for modifying existing inquiries
 * 
 * This schema is used when updating inquiry records through admin interface.
 * All fields except ID are optional to allow partial updates.
 * 
 * Used in:
 * - Admin inquiry edit forms
 * - Update operations in inquiryActions.ts
 * - PATCH API endpoints
 */
export const inquiryUpdateSchema = inquirySchema.partial().extend({
  id: z.string().min(1, "ID is required"), 
});

/**
 * TypeScript type definitions inferred from Zod schemas
 * 
 * These types are automatically generated from the schemas above
 * and provide compile-time type safety throughout the application.
 */
export type InquiryData = z.infer<typeof inquirySchema>; // Complete inquiry object
export type InquiryFormData = z.infer<typeof inquiryFormSchema>; // Form submission data
export type InquiryUpdateData = z.infer<typeof inquiryUpdateSchema>; // Update operation data

/**
 * Utility types for specific enum values
 * 
 * These types provide autocomplete and type safety when working
 * with specific field values in the application.
 */
export type WorkflowOption = "dna-extraction" | "sequencing" | "pcr-amplification" | "bioinformatics" | "quantification" | "complete-workflow";
export type ServiceType = "laboratory" | "bioinformatics" | "equipment" | "retail" | "research" | "training";
export type SpeciesType = "human" | "plant" | "animal" | "microbe-prokaryote" | "microbe-eukaryote" | "other";
export type WorkflowTypeOption = "complete-bioinfo" | "complete" | "individual";
