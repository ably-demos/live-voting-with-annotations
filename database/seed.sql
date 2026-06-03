INSERT INTO shows (name) VALUES ('Spring 2026'), ('Hot Takes');

-- Spring 2026 polls
INSERT INTO polls (show_id, question, sort_order)
VALUES
  (1, 'What is your favourite programming language?', 0),
  (1, 'How many years of experience do you have?', 1),
  (1, 'What is your preferred work setup?', 2);

-- Spring 2026 options
INSERT INTO poll_options (poll_id, label, sort_order) VALUES
  (1, 'TypeScript', 0), (1, 'Python', 1), (1, 'Rust', 2), (1, 'Go', 3),
  (2, '0–2 years', 0), (2, '3–5 years', 1), (2, '6–10 years', 2), (2, '10+ years', 3),
  (3, 'Fully remote', 0), (3, 'Hybrid', 1), (3, 'In office', 2);

-- Hot Takes polls
INSERT INTO polls (show_id, question, sort_order)
VALUES
  (2, 'Tabs or spaces?', 0),
  (2, 'Light mode or dark mode?', 1),
  (2, 'How much of your code is AI-assisted?', 2);

-- Hot Takes options
INSERT INTO poll_options (poll_id, label, sort_order) VALUES
  (4, 'Tabs', 0), (4, 'Spaces', 1),
  (5, 'Light mode', 0), (5, 'Dark mode', 1),
  (6, 'Almost none', 0), (6, 'Some', 1), (6, 'About half', 2), (6, 'Most of it', 3);
