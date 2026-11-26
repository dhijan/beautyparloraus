-- Starter content for a fresh database. Each block only inserts when its table
-- is still empty, so re-running never duplicates rows or overwrites edits made
-- in the admin console.

INSERT INTO client_reviews (
  client_name,
  service_name,
  location,
  rating,
  review_text,
  avatar_letter,
  is_featured,
  display_order
)
SELECT * FROM (
  VALUES
  (
    'Sophia Anderson',
    'Brow Lamination',
    'Roselands',
    5,
    'I have been coming to Brow Beauty Hub for over a year and the results are always flawless. My brow lamination lasts so long and the team really takes the time to shape them perfectly for my face.',
    'S',
    TRUE,
    1
  ),
  (
    'Emily Chen',
    'Lash Extensions',
    'Hurstville',
    5,
    'I had my lash extensions done at the Hurstville branch and I am obsessed. They looked so natural yet full, exactly what I asked for.',
    'E',
    TRUE,
    2
  ),
  (
    'Rachel Patel',
    'Facial',
    'Hornsby',
    5,
    'The deep cleanse facial at Brow Beauty Hub is incredible. My skin was glowing for weeks and the staff were very knowledgeable.',
    'R',
    TRUE,
    3
  )
) AS seed (client_name, service_name, location, rating, review_text, avatar_letter, is_featured, display_order)
WHERE NOT EXISTS (SELECT 1 FROM client_reviews);

INSERT INTO homepage_stats (
  stat_value,
  stat_suffix,
  stat_label,
  display_order,
  is_active
)
SELECT * FROM (
  VALUES
  ('5000', '+', 'Happy Clients', 1, TRUE),
  ('4', '', 'Locations in Sydney', 2, TRUE),
  ('10', '+', 'Specialist Therapists', 3, TRUE),
  ('20', '+', 'Beauty Treatments', 4, TRUE)
) AS seed (stat_value, stat_suffix, stat_label, display_order, is_active)
WHERE NOT EXISTS (SELECT 1 FROM homepage_stats);
