import { Modal, Notice, Setting, type App } from "obsidian";

export interface FormField {
  key: string;
  label: string;
  placeholder?: string;
  value?: string;
  type?: "text" | "toggle";
}

/**
 * Small text/toggle prompt used by version management actions.
 */
export class FormModal extends Modal {
  private values: Record<string, string | boolean>;

  constructor(
    app: App,
    private readonly titleText: string,
    private readonly fields: FormField[],
    private readonly onSubmit: (values: Record<string, string | boolean>) => void | Promise<void>,
  ) {
    super(app);
    this.values = Object.fromEntries(
      fields.map((field) => [field.key, field.type === "toggle" ? field.value === "true" || field.value === "1" : field.value ?? ""]),
    );
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: this.titleText });
    for (const field of this.fields) {
      const setting = new Setting(contentEl).setName(field.label);
      if (field.type === "toggle") {
        setting.addToggle((toggle) => {
          toggle.setValue(Boolean(this.values[field.key]));
          toggle.onChange((value) => {
            this.values[field.key] = value;
          });
        });
      } else {
        setting.addText((text) => {
          text.setPlaceholder(field.placeholder ?? "");
          text.setValue(String(this.values[field.key] ?? ""));
          text.onChange((value) => {
            this.values[field.key] = value;
          });
        });
      }
    }
    new Setting(contentEl)
      .addButton((button) => {
        button.setButtonText("取消").onClick(() => this.close());
      })
      .addButton((button) => {
        button.setCta().setButtonText("确定").onClick(() => {
          void Promise.resolve(this.onSubmit(this.values)).then(() => this.close()).catch((error) => {
            new Notice(error instanceof Error ? error.message : String(error));
          });
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
