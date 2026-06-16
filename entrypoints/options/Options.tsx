import { SettingsForm } from "../../src/ui/SettingsForm";

export default function Options() {
  return (
    <>
      <header className="options-header">
        <h1>Settings</h1>
      </header>
      <SettingsForm showHint />
    </>
  );
}
