export type DomainSlug = "full-stack" | "ui-ux" | "python" | "cpp" | "artificial-intelligence" | "cyber-security";

/**
 * Task numbers accepted by the database constraint on public.submissions.task_no.
 * Keep this in sync with supabase/migrations/20261203000000_fix_submissions_task_no_constraint.sql
 * and with the longest task list below (1..10).
 */
export const MIN_TASK_NO = 1;
export const MAX_TASK_NO = 10;

export function isValidTaskNo(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_TASK_NO &&
    value <= MAX_TASK_NO
  );
}

export interface TaskDef {
  no: number;
  title: string;
  description: string;
  requires: { github?: boolean; project?: boolean; drive?: boolean; linkedin?: boolean };
}

const task = (
  no: number,
  title: string,
  description: string,
  requires: { github?: boolean; project?: boolean; drive?: boolean; linkedin?: boolean } = { github: true, project: true, drive: true },
): TaskDef => ({ no, title, description, requires });

const LINKEDIN_TASK: TaskDef = task(
  1,
  "Post Offer Letter on LinkedIn",
  "Download your official YR NOVATECH internship offer letter from the portal. Post it on your LinkedIn profile with a brief message about your internship. Submit the LinkedIn post URL below for admin review.",
  { linkedin: true },
);

export const DOMAIN_TASKS: Record<DomainSlug, TaskDef[]> = {
  "full-stack": [
    LINKEDIN_TASK,
    task(2, "Portfolio Website", "Build a responsive, professional portfolio website showcasing your skills, projects, and contact information. Use HTML, CSS, and JavaScript (or a framework). The site must include a navbar, hero section, about section, projects gallery, skills section, and a contact form with validation. Deliverables: GitHub repository, live deployment URL, and a brief README explaining your approach."),
    task(3, "REST API & Backend Development", "Develop a RESTful API using Node.js/Express, Django, or Laravel with proper route design, input validation, error handling, and JSON responses. Implement at least 4 CRUD endpoints with database integration (SQLite or PostgreSQL). Include API documentation. Deliverables: GitHub repo, API documentation, and README explaining endpoints and data models."),
    task(4, "Authentication & Database Integration", "Implement a complete user authentication system with sign-up, login, logout, password reset, and session management. Use a backend framework with a real database. Include form validation, error handling, and protected routes. Deliverables: GitHub repo, deployment URL, and documentation explaining the auth flow and security measures."),
    task(5, "Full Stack Real-World Application", "Build a complete full-stack CRUD application (e.g., inventory manager, blog platform, or task tracker) with create, read, update, and delete operations. Include search/filter functionality, pagination, proper error handling, and loading states. Use a database for persistence. Deliverables: GitHub repo, live URL, and a README with setup instructions and architecture overview."),
  ],
  "ui-ux": [
    LINKEDIN_TASK,
    task(2, "UX Research & Problem Definition", "Conduct UX research for a mobile or web application. Define the problem statement, identify target users, create 2-3 user personas, conduct competitive analysis of 3 existing products, and document user pain points. Deliverables: Research document covering problem definition, personas, and competitive analysis."),
    task(3, "User Flows & Information Architecture", "Design complete user flows and information architecture for the application from Task 2. Create task flows for core user journeys, define the sitemap and navigation structure, and map out the screen hierarchy. Deliverables: User flow diagrams, sitemap, and IA documentation."),
    task(4, "Wireframes & Low-Fidelity Prototypes", "Create wireframes for all core screens (minimum 8 screens). Build low-fidelity clickable prototypes in Figma demonstrating the primary user journey. Include annotations explaining interaction patterns and layout decisions. Deliverables: Figma wireframe file with clickable prototype and annotation notes."),
    task(5, "High-Fidelity Design System & Screens", "Design high-fidelity screens for all core screens using a consistent design system. Define typography, color palette, spacing system, component library (buttons, inputs, cards, navigation), and iconography. Ensure responsive designs for mobile and desktop. Deliverables: Figma file with design system and all high-fidelity screens."),
    task(6, "Interactive Prototype & Usability Report", "Create a fully interactive high-fidelity prototype in Figma with realistic interactions, transitions, and micro-animations. Conduct a heuristic evaluation using Nielsen's heuristics. Document usability considerations, accessibility notes (WCAG), and design handoff specifications. Deliverables: Interactive Figma prototype, heuristic evaluation report, and handoff documentation."),
  ],
  python: [
    LINKEDIN_TASK,
    task(2, "Data Processing Pipeline", "Build a Python data processing pipeline that reads raw data from files (CSV, JSON, or API), cleans and transforms it, and outputs structured results. Handle missing values, type conversions, and edge cases. Implement logging and configuration management. Deliverables: GitHub repo with source code, sample input/output data, and README with setup instructions."),
    task(3, "REST API Development", "Develop a RESTful API using Flask or FastAPI with proper route design, input validation, error handling, and JSON responses. Implement at least 4 CRUD endpoints with database integration (SQLite or PostgreSQL). Include API documentation. Deliverables: GitHub repo, API documentation, and README explaining endpoints and data models."),
    task(4, "Automated Testing & Code Quality", "Write comprehensive unit tests and integration tests for your Python project using pytest. Achieve at least 80% test coverage. Implement code quality tools (flake8, black, mypy). Set up a CI pipeline using GitHub Actions. Deliverables: GitHub repo with test suite, coverage report, and CI configuration."),
    task(5, "Data Analysis & Visualization", "Perform end-to-end data analysis on a real-world dataset (minimum 1000 rows). Clean the data, perform exploratory data analysis with statistical summaries, create at least 5 meaningful visualizations, and document your findings with conclusions. Deliverables: Jupyter notebook, dataset documentation, visualizations, and findings report."),
    task(6, "Deployment & Project Documentation", "Package your best Python project for production deployment. Create a Docker container or deploy to a cloud platform. Write comprehensive documentation including architecture overview, setup guide, API docs, and a code review reflecting on what you learned. Deliverables: GitHub repo, deployment, and complete documentation."),
  ],
  cpp: [
    LINKEDIN_TASK,
    task(2, "Data Structures Implementation", "Implement core data structures from scratch: linked list (singly and doubly), stack, and queue. Each must include insert, delete, search, and traversal operations with proper memory management (no memory leaks). Write unit tests for each structure. Deliverables: GitHub repo with source code, test suite, and documentation explaining time/space complexity."),
    task(3, "File-Based Database System", "Build a file-based database system that supports persistent storage of records with CRUD operations. Implement file I/O, record indexing, search functionality, and data serialization. Handle concurrent access considerations. Deliverables: GitHub repo, source code with header files, and documentation with usage examples."),
    task(4, "OOP Design Patterns Project", "Develop a multi-module C++ project applying at least 3 design patterns (Singleton, Factory, Observer, Strategy, or similar). Implement proper encapsulation, inheritance, polymorphism, and abstract classes. Use header/source separation with a Makefile or CMake build system. Deliverables: GitHub repo, build system files, and documentation explaining the patterns used."),
    task(5, "Algorithm Optimization & Benchmarking", "Implement 3 sorting algorithms and 3 search algorithms. Perform time complexity analysis with real benchmarks. Create a benchmarking framework that compares algorithms on different input sizes and generates performance reports. Deliverables: GitHub repo with benchmarking code, performance graphs/charts, and analysis report."),
    task(6, "Complete Application & Documentation", "Build a complete console or GUI application in C++ (e.g., inventory system, expense tracker, or text editor). Include proper error handling, input validation, file persistence, and a clean user interface. Write comprehensive documentation. Deliverables: GitHub repo with full source code, build instructions, user manual, and code review."),
  ],
  "artificial-intelligence": [
    LINKEDIN_TASK,
    task(2, "Data Collection & Preprocessing", "Collect a real-world dataset with a minimum of 1000 samples from a public source such as Kaggle, UCI, or a public API. Clean the dataset by handling missing values, duplicates, incorrect data types, and relevant outliers. Perform suitable feature engineering and document the complete preprocessing pipeline. Deliverables: GitHub repository, clean dataset, preprocessing Python script or Jupyter Notebook, data documentation, and screenshots/output."),
    task(3, "AI Hand Gesture Recognition", "Build a simple AI-based hand gesture recognition system using a webcam. The system should recognize basic hand gestures such as Open Hand, Fist, Thumbs Up, and Victory/Peace and display the detected gesture on the screen in real time. Deliverables: GitHub repository, working demo/video, short explanation of the technology used, screenshots of the working project, and README documentation."),
    task(4, "AI Hand Gesture Computer Control System", "Build an AI-powered hand gesture system that uses a webcam to control basic computer actions. The system should detect hand movements or gestures and use them to perform actions such as moving the mouse cursor, clicking, scrolling, controlling volume, or another suitable computer function. Deliverables: GitHub repository, working demo/video, short explanation of the AI/computer-vision approach, gesture-to-action documentation, and screenshots of the working project."),
    task(5, "RAG-Based AI Knowledge Assistant", "Build a Retrieval-Augmented Generation (RAG) based AI knowledge assistant that allows users to ask questions about a collection of documents. Implement document processing, text chunking, embeddings, retrieval/vector search, and AI-generated responses using the retrieved context. Deliverables: GitHub repository, working RAG application, sample documents, demo video, technical architecture explanation, screenshots, and README documentation."),
    task(6, "AI Agent & Automation System", "Design and build an AI agent that can perform automated tasks using tools, APIs, or external services. The agent should accept user instructions, break them into sub-tasks, call appropriate tools or APIs, and return structured results. Include conversation or command history, error handling, and a clear explanation of the agent's reasoning or decision logic. Deliverables: GitHub repository, working agent demo, demo video, tool/API integration documentation, screenshots, and README."),
    task(7, "Natural Language Processing Application", "Develop an NLP-based AI application that processes real-world text data and performs an intelligent task such as sentiment analysis, text classification, summarization, entity extraction, document analysis, or another suitable NLP use case. The project should demonstrate text preprocessing, AI/NLP implementation, evaluation, and meaningful output. Deliverables: GitHub repository, dataset/text samples, working demo, model/evaluation results, screenshots, and technical documentation."),
    task(8, "Multimodal AI Application", "Develop an AI application capable of working with multiple input types such as text and images. The system should analyze the provided inputs and generate a meaningful response, classification, description, recommendation, or other useful result. Document how the different input types are processed and combined. Deliverables: GitHub repository, working application/demo, demo video, sample inputs and outputs, technical architecture, screenshots, and README documentation."),
    task(9, "Advanced AI Model Deployment", "Package and deploy a trained AI/ML model as a production-ready service or application. Implement a prediction API or interactive demo interface, add input validation, error handling, and request logging. Containerize or deploy to a cloud platform. Deliverables: GitHub repository, deployed application or API endpoint, demo video, deployment architecture documentation, and README."),
    task(10, "AI-Powered Real-World Application", "Develop a complete production-style AI/ML application that solves a practical real-world problem. The final project should combine the skills learned throughout the internship and include data/input processing, an AI/ML model or LLM component, backend/API where appropriate, a user-facing interface, model evaluation, error handling, testing, deployment, and technical documentation. The final project must be a functional application and not only a notebook, tutorial, or theory project. Deliverables: Complete GitHub repository, working/live deployed application where applicable, demo video, technical architecture documentation, model/evaluation results, screenshots, complete README, and final project report."),
  ],
  "cyber-security": [
    task(1, "Cyber Security Fundamentals & Security Assessment", "Learn basic cybersecurity concepts and perform a security assessment of a safe test website or application. Identify common security risks, document the findings, and provide basic recommendations. Submission: Security assessment report, list of identified risks, recommendations, GitHub/documentation link if applicable.", { github: true, drive: true }),
    task(2, "Web Application Security Testing", "Perform basic security testing on a legal test application or locally created application. Identify common vulnerabilities such as weak authentication, insecure input handling, and basic OWASP Top 10 issues. Submission: Vulnerability report, evidence/screenshots, risk level for each finding, recommended fixes.", { github: true, project: true, drive: true }),
    task(3, "Cyber Security Monitoring Dashboard", "Build a simple cybersecurity monitoring dashboard that displays security events and identifies suspicious activities such as repeated failed login attempts, unusual access attempts, or suspicious IP activity using safe sample/test logs. Submission: Working dashboard, GitHub repository, demo video/screenshots, short explanation of detection logic.", { github: true, project: true, drive: true }),
    task(4, "Network Security & Vulnerability Analysis", "Analyze a safe test network or simulated network environment. Identify open services, unnecessary exposure, common security weaknesses, and possible risks. Document how the environment can be secured. Submission: Network/security assessment report, network diagram if applicable, findings and risk levels, security recommendations.", { github: true, project: true, drive: true }),
    task(5, "Cyber Security Monitoring & Threat Detection Dashboard", "Build a complete cybersecurity monitoring dashboard using safe sample/test security logs. The system should import/read security logs, display security events, detect suspicious activities, identify repeated failed login attempts, identify suspicious IP activity, assign basic severity levels, show security statistics, and provide a clear dashboard for monitoring detected threats. Include a simple user interface and documented detection logic. Submission: Working cybersecurity monitoring dashboard, GitHub repository, demo video, project documentation, screenshots, explanation of the security detection methods used.", { github: true, project: true, drive: true }),
  ],
};

export function getTasksForSlug(slug: string | undefined | null, duration?: string): TaskDef[] {
  if (!slug) return [];
  if (slug === "artificial-intelligence") {
    if (duration === "1 Month") return AIML_TASKS_1M;
    if (duration === "2 Months") return AIML_TASKS_2M;
    return AIML_TASKS_3M;
  }
  if (slug === "full-stack") {
    if (duration === "1 Month") return FULLSTACK_TASKS_1M;
    if (duration === "2 Months") return FULLSTACK_TASKS_2M;
    return FULLSTACK_TASKS_3M;
  }
  return DOMAIN_TASKS[slug as DomainSlug] ?? [];
}

/**
 * Derive the status shown for an internship from real required-task completion.
 *
 * The stored `internships.status` column is maintained by a database trigger.
 * Some deployed trigger versions compute the required task count from duration
 * alone (for example 3 tasks for every 1-month internship), while the portal
 * computes a domain-aware count (Full Stack / AI 1 Month = 5). That mismatch can
 * leave a row marked `completed` while only 4 of 5 required tasks are approved.
 *
 * Never trust a stored `completed` status on its own: completion is only shown
 * when every required task is approved and nothing is still waiting for review.
 * `cancelled` and un-approved `pending` applications keep their state so the
 * admin workflow is unchanged.
 */
export function deriveInternshipStatus(
  storedStatus: string | null | undefined,
  approvedTaskCount: number,
  requiredTaskCount: number,
  pendingReviewCount = 0,
): string {
  const stored = (storedStatus ?? "").trim().toLowerCase();

  // Administrative cancellation always wins.
  if (stored === "cancelled") return "cancelled";

  // A known requirement, fully approved, with no outstanding review.
  if (
    requiredTaskCount > 0 &&
    approvedTaskCount >= requiredTaskCount &&
    pendingReviewCount === 0
  ) {
    return "completed";
  }

  // Applications that have not been approved yet keep their pending state.
  if (stored === "pending") return "pending";

  // Anything else that is not genuinely complete is in progress.
  if (stored === "active" || stored === "completed") return "active";

  return stored || "active";
}

/** User-facing label for a derived internship status. */
export function internshipStatusLabel(status: string): string {
  if (status === "active") return "In Progress";
  if (!status) return "Unknown";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const FULLSTACK_TASKS_1M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Portfolio Website", "Build a responsive, professional portfolio website showcasing your skills, projects, and contact information. Use HTML, CSS, and JavaScript (or a framework). The site must include a navbar, hero section, about section, projects gallery, skills section, and a contact form with validation. Deliverables: GitHub repository, live deployment URL, and a brief README explaining your approach."),
  task(3, "REST API & Backend Development", "Develop a RESTful API using Node.js/Express, Django, or Laravel with proper route design, input validation, error handling, and JSON responses. Implement at least 4 CRUD endpoints with database integration (SQLite or PostgreSQL). Include API documentation. Deliverables: GitHub repo, API documentation, and README explaining endpoints and data models."),
  task(4, "Authentication & Database Integration", "Implement a complete user authentication system with sign-up, login, logout, password reset, and session management. Use a backend framework with a real database. Include form validation, error handling, and protected routes. Deliverables: GitHub repo, deployment URL, and documentation explaining the auth flow and security measures."),
  task(5, "Full Stack Real-World Application", "Build a complete full-stack CRUD application (e.g., inventory manager, blog platform, or task tracker) with create, read, update, and delete operations. Include search/filter functionality, pagination, proper error handling, and loading states. Use a database for persistence. Deliverables: GitHub repo, live URL, and a README with setup instructions and architecture overview."),
];

const FULLSTACK_TASKS_2M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Portfolio Website", "Build a responsive, professional portfolio website showcasing your skills, projects, and contact information. Use HTML, CSS, and JavaScript (or a framework). The site must include a navbar, hero section, about section, projects gallery, skills section, and a contact form with validation. Deliverables: GitHub repository, live deployment URL, and a brief README explaining your approach."),
  task(3, "REST API & Backend Development", "Develop a RESTful API using Node.js/Express, Django, or Laravel with proper route design, input validation, error handling, and JSON responses. Implement at least 4 CRUD endpoints with database integration (SQLite or PostgreSQL). Include API documentation. Deliverables: GitHub repo, API documentation, and README explaining endpoints and data models."),
  task(4, "Authentication & Database Integration", "Implement a complete user authentication system with sign-up, login, logout, password reset, and session management. Use a backend framework with a real database. Include form validation, error handling, and protected routes. Deliverables: GitHub repo, deployment URL, and documentation explaining the auth flow and security measures."),
  task(5, "Advanced Frontend & API Integration", "Build a modern single-page application with a frontend framework (React, Vue, or Angular) that integrates with the REST API from Task 3. Implement client-side routing, state management, form handling, error boundaries, and responsive layouts. Deliverables: GitHub repo, live deployment URL, and documentation covering the frontend architecture and API integration."),
  task(6, "Database-Driven Full Stack System", "Develop a full-stack application with a normalized database schema, relationships, and complex queries. Implement pagination, search/filter, sorting, and data validation on both client and server. Include database migrations and seed data. Deliverables: GitHub repo, live URL, database schema documentation, and README with setup instructions."),
  task(7, "Full Stack Real-World Application", "Build a production-quality full-stack application that combines frontend, backend, database, authentication, and API integration. Include error handling, loading states, input validation, responsive design, and comprehensive documentation. Deliverables: GitHub repo, live URL, architecture overview, and README with setup and deployment instructions."),
];

const FULLSTACK_TASKS_3M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Portfolio Website", "Build a responsive, professional portfolio website showcasing your skills, projects, and contact information. Use HTML, CSS, and JavaScript (or a framework). The site must include a navbar, hero section, about section, projects gallery, skills section, and a contact form with validation. Deliverables: GitHub repository, live deployment URL, and a brief README explaining your approach."),
  task(3, "REST API & Backend Development", "Develop a RESTful API using Node.js/Express, Django, or Laravel with proper route design, input validation, error handling, and JSON responses. Implement at least 4 CRUD endpoints with database integration (SQLite or PostgreSQL). Include API documentation. Deliverables: GitHub repo, API documentation, and README explaining endpoints and data models."),
  task(4, "Authentication & Database Integration", "Implement a complete user authentication system with sign-up, login, logout, password reset, and session management. Use a backend framework with a real database. Include form validation, error handling, and protected routes. Deliverables: GitHub repo, deployment URL, and documentation explaining the auth flow and security measures."),
  task(5, "Advanced Frontend & API Integration", "Build a modern single-page application with a frontend framework (React, Vue, or Angular) that integrates with the REST API from Task 3. Implement client-side routing, state management, form handling, error boundaries, and responsive layouts. Deliverables: GitHub repo, live deployment URL, and documentation covering the frontend architecture and API integration."),
  task(6, "Database-Driven Full Stack System", "Develop a full-stack application with a normalized database schema, relationships, and complex queries. Implement pagination, search/filter, sorting, and data validation on both client and server. Include database migrations and seed data. Deliverables: GitHub repo, live URL, database schema documentation, and README with setup instructions."),
  task(7, "Real-Time Full Stack Application", "Build a full-stack application with real-time features using WebSockets or Server-Sent Events. Implement live updates, notifications, or collaborative features. Include event handling, connection management, and fallback mechanisms. Deliverables: GitHub repo, live URL, real-time feature documentation, and demo video."),
  task(8, "Full Stack Performance & Security Implementation", "Optimize the full-stack application for performance and security. Implement caching strategies, query optimization, lazy loading, code splitting, CSRF protection, input sanitization, rate limiting, and security headers. Deliverables: GitHub repo, performance benchmarks, security audit report, and documentation of optimizations."),
  task(9, "Production Deployment & DevOps", "Deploy the full-stack application to a production hosting platform (Vercel, Netlify, Railway, or AWS). Configure environment variables, CI/CD pipeline, error logging, monitoring, and automated testing. Set up database backups and deployment scripts. Deliverables: GitHub repo with CI/CD config, production deployment URL, deployment documentation, and runbook."),
  task(10, "Full Stack Real-World Application", "Develop a complete production-style full-stack application that solves a practical real-world problem. The final project should combine all skills learned throughout the internship: frontend framework, backend API, database design, authentication, real-time features, testing, deployment, and documentation. Deliverables: Complete GitHub repository, working/live deployed application, demo video, technical architecture documentation, test coverage report, and final project report."),
];

const AIML_TASKS_1M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Data Collection & Preprocessing", "Collect a real-world dataset with a minimum of 1000 samples from a public source such as Kaggle, UCI, or a public API. Clean the dataset by handling missing values, duplicates, incorrect data types, and relevant outliers. Perform suitable feature engineering and document the complete preprocessing pipeline. Deliverables: GitHub repository, clean dataset, preprocessing Python script or Jupyter Notebook, data documentation, and screenshots/output."),
  task(3, "AI Hand Gesture Recognition", "Build a simple AI-based hand gesture recognition system using a webcam. The system should recognize basic hand gestures such as Open Hand, Fist, Thumbs Up, and Victory/Peace and display the detected gesture on the screen in real time. Deliverables: GitHub repository, working demo/video, short explanation of the technology used, screenshots of the working project, and README documentation."),
  task(4, "AI Hand Gesture Computer Control System", "Build an AI-powered hand gesture system that uses a webcam to control basic computer actions. The system should detect hand movements or gestures and use them to perform actions such as moving the mouse cursor, clicking, scrolling, controlling volume, or another suitable computer function. Deliverables: GitHub repository, working demo/video, short explanation of the AI/computer-vision approach, gesture-to-action documentation, and screenshots of the working project."),
  task(5, "AI-Powered Real-World Application", "Develop a complete AI/ML application that solves a practical real-world problem. The project must include an AI/ML component, user input, data/model processing, and a meaningful prediction, classification, recommendation, detection, or AI-generated output. The project must be a functional application and should demonstrate how AI/ML can be applied to a real-world use case. Deliverables: Complete GitHub repository, working project/demo, demo video, technical documentation, screenshots, and README with setup and usage instructions."),
];

const AIML_TASKS_2M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Data Collection & Preprocessing", "Collect a real-world dataset with a minimum of 1000 samples from a public source such as Kaggle, UCI, or a public API. Clean the dataset by handling missing values, duplicates, incorrect data types, and relevant outliers. Perform suitable feature engineering and document the complete preprocessing pipeline. Deliverables: GitHub repository, clean dataset, preprocessing Python script or Jupyter Notebook, data documentation, and screenshots/output."),
  task(3, "AI Hand Gesture Recognition", "Build a simple AI-based hand gesture recognition system using a webcam. The system should recognize basic hand gestures such as Open Hand, Fist, Thumbs Up, and Victory/Peace and display the detected gesture on the screen in real time. Deliverables: GitHub repository, working demo/video, short explanation of the technology used, screenshots of the working project, and README documentation."),
  task(4, "AI Hand Gesture Computer Control System", "Build an AI-powered hand gesture system that uses a webcam to control basic computer actions. The system should detect hand movements or gestures and use them to perform actions such as moving the mouse cursor, clicking, scrolling, controlling volume, or another suitable computer function. Deliverables: GitHub repository, working demo/video, short explanation of the AI/computer-vision approach, gesture-to-action documentation, and screenshots of the working project."),
  task(5, "RAG-Based AI Knowledge Assistant", "Build a Retrieval-Augmented Generation (RAG) based AI knowledge assistant that allows users to ask questions about a collection of documents. Implement document processing, text chunking, embeddings, retrieval/vector search, and AI-generated responses using the retrieved context. Deliverables: GitHub repository, working RAG application, sample documents, demo video, technical architecture explanation, screenshots, and README documentation."),
  task(6, "AI Agent & Automation System", "Design and build an AI agent that can perform automated tasks using tools, APIs, or external services. The agent should accept user instructions, break them into sub-tasks, call appropriate tools or APIs, and return structured results. Include conversation or command history, error handling, and a clear explanation of the agent's reasoning or decision logic. Deliverables: GitHub repository, working agent demo, demo video, tool/API integration documentation, screenshots, and README."),
  task(7, "AI-Powered Real-World Application", "Develop a complete AI/ML application that solves a practical real-world problem by combining the concepts learned during the internship. The application should include appropriate AI/ML or LLM technology, data/input processing, application logic, user interaction, meaningful output, testing, and proper documentation. Deliverables: Complete GitHub repository, working application/demo, demo video, technical documentation, screenshots, and README with setup and usage instructions."),
];

const AIML_TASKS_3M: TaskDef[] = [
  LINKEDIN_TASK,
  task(2, "Data Collection & Preprocessing", "Collect a real-world dataset with a minimum of 1000 samples from a public source such as Kaggle, UCI, or a public API. Clean the dataset by handling missing values, duplicates, incorrect data types, and relevant outliers. Perform suitable feature engineering and document the complete preprocessing pipeline. Deliverables: GitHub repository, clean dataset, preprocessing Python script or Jupyter Notebook, data documentation, and screenshots/output."),
  task(3, "AI Hand Gesture Recognition", "Build a simple AI-based hand gesture recognition system using a webcam. The system should recognize basic hand gestures such as Open Hand, Fist, Thumbs Up, and Victory/Peace and display the detected gesture on the screen in real time. Deliverables: GitHub repository, working demo/video, short explanation of the technology used, screenshots of the working project, and README documentation."),
  task(4, "AI Hand Gesture Computer Control System", "Build an AI-powered hand gesture system that uses a webcam to control basic computer actions. The system should detect hand movements or gestures and use them to perform actions such as moving the mouse cursor, clicking, scrolling, controlling volume, or another suitable computer function. Deliverables: GitHub repository, working demo/video, short explanation of the AI/computer-vision approach, gesture-to-action documentation, and screenshots of the working project."),
  task(5, "RAG-Based AI Knowledge Assistant", "Build a Retrieval-Augmented Generation (RAG) based AI knowledge assistant that allows users to ask questions about a collection of documents. Implement document processing, text chunking, embeddings, retrieval/vector search, and AI-generated responses using the retrieved context. Deliverables: GitHub repository, working RAG application, sample documents, demo video, technical architecture explanation, screenshots, and README documentation."),
  task(6, "AI Agent & Automation System", "Design and build an AI agent that can perform automated tasks using tools, APIs, or external services. The agent should accept user instructions, break them into sub-tasks, call appropriate tools or APIs, and return structured results. Include conversation or command history, error handling, and a clear explanation of the agent's reasoning or decision logic. Deliverables: GitHub repository, working agent demo, demo video, tool/API integration documentation, screenshots, and README."),
  task(7, "Natural Language Processing Application", "Develop an NLP-based AI application that processes real-world text data and performs an intelligent task such as sentiment analysis, text classification, summarization, entity extraction, document analysis, or another suitable NLP use case. The project should demonstrate text preprocessing, AI/NLP implementation, evaluation, and meaningful output. Deliverables: GitHub repository, dataset/text samples, working demo, model/evaluation results, screenshots, and technical documentation."),
  task(8, "Multimodal AI Application", "Develop an AI application capable of working with multiple input types such as text and images. The system should analyze the provided inputs and generate a meaningful response, classification, description, recommendation, or other useful result. Document how the different input types are processed and combined. Deliverables: GitHub repository, working application/demo, demo video, sample inputs and outputs, technical architecture, screenshots, and README documentation."),
  task(9, "Advanced AI Model Deployment", "Package and deploy a trained AI/ML model as a production-ready service or application. Implement a prediction API or interactive demo interface, add input validation, error handling, and request logging. Containerize or deploy to a cloud platform. Deliverables: GitHub repository, deployed application or API endpoint, demo video, deployment architecture documentation, and README."),
  task(10, "AI-Powered Real-World Application", "Develop a complete production-style AI/ML application that solves a practical real-world problem. The final project should combine the skills learned throughout the internship and include data/input processing, an AI/ML model or LLM component, backend/API where appropriate, a user-facing interface, model evaluation, error handling, testing, deployment, and technical documentation. The final project must be a functional application and not only a notebook, tutorial, or theory project. Deliverables: Complete GitHub repository, working/live deployed application where applicable, demo video, technical architecture documentation, model/evaluation results, screenshots, complete README, and final project report."),
];
