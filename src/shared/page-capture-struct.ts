export interface LandmarkEntry {
  role: string;
  label: string;
  preview: string;
}

export interface NavEntry {
  text: string;
  href: string;
}

export interface ControlEntry {
  tag: string;
  role: string;
  label: string;
}

export interface PageCaptureStruct {
  landmarks: LandmarkEntry[];
  navItems: NavEntry[];
  controls: ControlEntry[];
  listRowSamples: string[];
  headings: string[];
}
