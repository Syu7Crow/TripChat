export type Trip = {
  id: string;
  title: string;
  region?: string | null;
  start_date: string | null;
  end_date: string | null;
  header_color?: string | null;
  header_text_color?: string | null;
};
