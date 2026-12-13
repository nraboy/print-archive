import { LICENSES } from "@print-archive/shared";
import { useId } from "react";
import { FormField } from "@/components/form-field";
import { TagsInput } from "@/components/tags-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { FieldErrors } from "@/lib/forms";
import type { ProjectFormValues } from "@/lib/project-form";
import { useCategories } from "@/lib/projects";

interface ProjectFieldsProps {
  values: ProjectFormValues;
  onChange: (values: ProjectFormValues) => void;
  errors: FieldErrors;
  /** Shown right after the title: the file uploader when creating. */
  children?: React.ReactNode;
}

/** The metadata fields shared by the create and edit pages. */
export function ProjectFields({
  values,
  onChange,
  errors,
  children,
}: ProjectFieldsProps) {
  const categories = useCategories();
  const descriptionId = useId();
  const set = <K extends keyof ProjectFormValues>(
    key: K,
    value: ProjectFormValues[K],
  ) => onChange({ ...values, [key]: value });

  return (
    <div className="grid gap-5">
      <FormField
        label="Title"
        name="title"
        value={values.title}
        onChange={(e) => set("title", e.target.value)}
        error={errors.title}
        maxLength={100}
      />

      {children}

      <div className="grid gap-2">
        <Label htmlFor={descriptionId}>Description</Label>
        <Textarea
          id={descriptionId}
          className="min-h-60"
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
          aria-invalid={errors.description ? true : undefined}
          placeholder="Markdown supported"
        />
        {errors.description && (
          <p className="text-destructive text-sm">{errors.description}</p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label>Category</Label>
          <Select
            value={values.categoryId}
            onValueChange={(value) => set("categoryId", value)}
          >
            <SelectTrigger className="w-full" aria-label="Category">
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
            <SelectContent>
              {(categories.data ?? []).map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.categoryId && (
            <p className="text-destructive text-sm">{errors.categoryId}</p>
          )}
        </div>

        <div className="grid gap-2">
          <Label>License</Label>
          <Select
            value={values.license}
            onValueChange={(value) => set("license", value)}
          >
            <SelectTrigger className="w-full" aria-label="License">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LICENSES.map((license) => (
                <SelectItem key={license.id} value={license.id}>
                  {license.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <TagsInput
        value={values.tags}
        onChange={(tags) => set("tags", tags)}
        error={errors.tags}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          label="Original designer"
          name="designer"
          value={values.designer}
          onChange={(e) => set("designer", e.target.value)}
          error={errors.designer}
          maxLength={100}
        />
        <FormField
          label="Source URL"
          name="sourceUrl"
          type="url"
          placeholder="https://"
          value={values.sourceUrl}
          onChange={(e) => set("sourceUrl", e.target.value)}
          error={errors.sourceUrl}
        />
      </div>
    </div>
  );
}
