// Trivias de ejemplo que se crean la primera vez. "correct" = índice 0-3.
window.SAMPLE_QUIZZES = [
  {
    title: 'Agilidad y Scrum',
    description: 'Repaso rápido de la Guía Scrum y el Manifiesto Ágil.',
    timeLimit: 20,
    questions: [
      { text: '¿En qué año se publicó el Manifiesto Ágil?', options: ['1995', '2001', '2010', '2020'], correct: 1 },
      { text: '¿Cuántos valores tiene el Manifiesto Ágil?', options: ['3', '4', '5', '12'], correct: 1 },
      { text: '¿Cuál es la duración máxima de un Sprint en Scrum?', options: ['Una semana', 'Dos semanas', 'Un mes', 'Tres meses'], correct: 2 },
      { text: '¿Cuánto dura como máximo el Daily Scrum?', options: ['5 minutos', '15 minutos', '30 minutos', '1 hora'], correct: 1 },
      { text: '¿Quién es responsable de maximizar el valor del producto?', options: ['Scrum Master', 'Developers', 'Product Owner', 'Stakeholders'], correct: 2 },
      { text: '¿Cuál de estos NO es un artefacto de Scrum?', options: ['Product Backlog', 'Sprint Backlog', 'Incremento', 'Diagrama de Gantt'], correct: 3 },
      { text: '¿Qué compromiso está asociado al Incremento?', options: ['Definición de Terminado', 'Objetivo del Sprint', 'Objetivo del Producto', 'Velocidad'], correct: 0 },
      { text: '¿Para qué sirve la Retrospectiva del Sprint?', options: ['Presentar el producto al cliente', 'Planear formas de aumentar la calidad y la efectividad', 'Estimar el Product Backlog', 'Asignar tareas individuales'], correct: 1 },
      { text: 'En Kanban, ¿qué significa limitar el WIP?', options: ['Limitar el trabajo en curso', 'Limitar el presupuesto', 'Limitar las reuniones', 'Limitar el tamaño del equipo'], correct: 0 },
      { text: '¿Cuáles son las 3 responsabilidades del Equipo Scrum según la Guía 2020?', options: ['Líder, Analista y Tester', 'Product Owner, Scrum Master y Developers', 'Cliente, Gerente y Equipo', 'Arquitecto, Diseñador y Programador'], correct: 1 },
    ],
  },
  {
    title: 'Ciencia de datos: abandono de clientes',
    description: 'Conceptos básicos de análisis de churn y modelos de clasificación.',
    timeLimit: 20,
    questions: [
      { text: '¿Qué significa "churn" en el análisis de clientes?', options: ['Clientes nuevos', 'Abandono de clientes', 'Clientes frecuentes', 'Ventas cruzadas'], correct: 1 },
      { text: '¿Qué tipo de problema es predecir si un cliente abandonará o no?', options: ['Regresión', 'Clustering', 'Clasificación', 'Series de tiempo'], correct: 2 },
      { text: '¿Qué métrica es más útil cuando las clases están desbalanceadas?', options: ['Accuracy', 'F1-score', 'Media', 'Moda'], correct: 1 },
      { text: '¿Qué biblioteca de Python se usa típicamente para manipular DataFrames?', options: ['pandas', 'flask', 'requests', 'pygame'], correct: 0 },
      { text: '¿Qué gráfico es ideal para ver la distribución de una variable numérica?', options: ['Gráfico de pastel', 'Histograma', 'Mapa', 'Tarjeta KPI'], correct: 1 },
      { text: '¿Qué técnica ayuda a evitar el sobreajuste (overfitting)?', options: ['Usar más columnas irrelevantes', 'Validación cruzada', 'Entrenar con el set de prueba', 'Eliminar la variable objetivo'], correct: 1 },
      { text: 'En una matriz de confusión, ¿qué es un "falso negativo"?', options: ['Predijo abandono y no abandonó', 'Predijo que se queda y sí abandonó', 'Predijo bien que se queda', 'Predijo bien que abandona'], correct: 1 },
      { text: '¿Qué herramienta de Microsoft se usa para crear dashboards interactivos?', options: ['Word', 'Power BI', 'Paint', 'Outlook'], correct: 1 },
      { text: '¿Qué hace un "train/test split"?', options: ['Une dos tablas', 'Separa datos para entrenar y evaluar', 'Elimina valores nulos', 'Normaliza variables'], correct: 1 },
      { text: '¿Qué modelo combina muchos árboles de decisión?', options: ['Regresión lineal', 'K-Means', 'Random Forest', 'PCA'], correct: 2 },
    ],
  },
];
