/**
 * Os modelos da plataforma (`catalogo-base.ts`) em ucraniano.
 *
 * A chave é o texto em português, como no dicionário das telas. Este mapa é
 * separado dele porque aqui o contexto é outro: "Investimento" nas telas é gasto
 * com anúncio; na proposta é a seção de pagamento.
 *
 * As variáveis ficam fora de frases que mudariam de forma com o número ou com o
 * caso ("Строк: 20 роб. дн.", e não "20 робочих днів"): o valor entra como está.
 *
 * `catalogo-em-ucraniano.test.ts` reprova texto novo do catálogo sem tradução.
 */
export const CATALOGO_EM_UCRANIANO: Readonly<Record<string, string>> = Object.freeze({
  // ─── Nomes dos modelos ───
  "Site institucional": "Корпоративний сайт",
  "Landing page": "Лендинг",
  "E-commerce": "Інтернет-магазин",
  "Catálogo imobiliário": "Каталог нерухомості",
  "Site profissional": "Сайт фахівця",
  "Sistema web": "Вебсистема",
  "Automação": "Автоматизація",
  "Projeto personalizado": "Індивідуальний проєкт",

  // ─── Títulos das seções ───
  "Resumo da proposta": "Короткий опис пропозиції",
  "Objetivos do projeto": "Цілі проєкту",
  "Estrutura do site": "Структура сайту",
  "Conteúdo": "Наповнення",
  "Design e experiência": "Дизайн і зручність користування",
  "Responsividade": "Адаптивність",
  "Desenvolvimento": "Розробка",
  "Integrações": "Інтеграції",
  "SEO": "SEO",
  "Etapas do projeto": "Етапи проєкту",
  "Prazo": "Строк виконання",
  "Investimento": "Умови оплати",
  "O que está incluído": "Що входить",
  "O que não está incluído": "Що не входить",
  "Responsabilidades do cliente": "Обов'язки замовника",
  "Garantia e suporte": "Гарантія та підтримка",
  "Condições comerciais": "Комерційні умови",
  "Aprovação": "Погодження",
  "Objetivo e conversão": "Мета і конверсія",
  "Estratégia": "Стратегія",
  "Estrutura": "Структура",
  "Conteúdo e copy": "Наповнення і тексти",
  "Conversão": "Конверсія",
  "Mensuração": "Аналітика",
  "Estrutura da loja": "Структура магазину",
  "Catálogo": "Каталог",
  "Carrinho e checkout": "Кошик і оформлення замовлення",
  "Pagamentos": "Способи оплати",
  "Entrega e frete": "Доставка",
  "Gestão": "Керування магазином",
  "Segurança": "Безпека",
  "Custos de terceiros": "Витрати на сторонні сервіси",
  "Objetivos": "Цілі",
  "Catálogo de imóveis": "Каталог об'єктів",
  "Busca e filtros": "Пошук і фільтри",
  "Página do imóvel": "Сторінка об'єкта",
  "Painel administrativo": "Панель керування",
  "WhatsApp": "WhatsApp",
  "Cadastro inicial": "Початкове наповнення",
  "Responsabilidades": "Обов'язки замовника",
  "Apresentação": "Про фахівця",
  "Serviços": "Послуги",
  "Credibilidade": "Кваліфікація та досвід",
  "Depoimentos": "Відгуки",
  "Contato": "Контакти",
  "Localização": "Розташування",
  "Contexto": "Вихідна ситуація",
  "Escopo funcional": "Функціональність",
  "Usuários e permissões": "Користувачі та права доступу",
  "Fluxos": "Процеси",
  "Área administrativa": "Адміністративна частина",
  "Arquitetura": "Архітектура",
  "Testes": "Тестування",
  "Publicação": "Запуск",
  "Fluxo": "Процес",
  "Gatilhos": "Тригери",
  "Ações": "Дії",
  "Exceções": "Винятки",
  "Monitoramento": "Моніторинг",
  "Manutenção": "Супровід",
  "Terceiros": "Сторонні сервіси",
  "Solução": "Рішення",
  "Escopo técnico": "Технічна частина",
  "Premissas": "Передумови",
  "Limitações": "Обмеження",
  "Materiais": "Матеріали",

  // ─── Textos comuns a vários modelos ───
  "Esta proposta apresenta {{project.name}} para {{client.company_or_name}}.":
    "Проєкт: {{project.name}}. Замовник: {{client.company_or_name}}.",
  "Esta proposta apresenta o planejamento, design e desenvolvimento do projeto {{project.name}} para {{client.company_or_name}}.":
    "Пропозиція охоплює планування, дизайн і розробку проєкту {{project.name}}. Замовник: {{client.company_or_name}}.",
  "O projeto tem como objetivo {{project.objective}}. A solução será estruturada de acordo com o público e os objetivos comerciais definidos.":
    "Мета проєкту: {{project.objective}}. Рішення буде побудовано з урахуванням визначеної аудиторії та комерційних цілей.",
  "A interface será desenvolvida de forma personalizada, considerando identidade visual, hierarquia, legibilidade, navegação e experiência em diferentes dispositivos.":
    "Інтерфейс розробляється індивідуально, з урахуванням фірмового стилю, візуальної ієрархії, читабельності, навігації та зручності на різних пристроях.",
  "O projeto será desenvolvido para computadores, notebooks, tablets e smartphones.":
    "Проєкт коректно працюватиме на комп'ютерах, ноутбуках, планшетах і смартфонах.",
  "Será aplicada estrutura técnica inicial favorável aos mecanismos de busca. Isso não representa garantia de posicionamento, tráfego ou quantidade de leads.":
    "Буде виконано базову технічну оптимізацію для пошукових систем. Це не є гарантією позицій у пошуку, трафіку чи кількості звернень.",
  "O projeto seguirá briefing e planejamento, arquitetura, design, desenvolvimento, configuração, testes, ajustes e publicação.":
    "Проєкт проходить такі етапи: бриф і планування, архітектура, дизайн, розробка, налаштування, тестування, доопрацювання та запуск.",
  "O prazo estimado é de {{schedule.estimated_days}} dias úteis, condicionado à aprovação, pagamento inicial quando aplicável e recebimento dos materiais necessários.":
    "Орієнтовно {{schedule.estimated_days}} роб. дн. Строк залежить від погодження пропозиції, першого платежу (якщо він передбачений) та отримання потрібних матеріалів.",
  "O investimento total para o escopo é de {{investment.total_formatted}}. As condições de pagamento estão na seção comercial.":
    "Загальна вартість робіт: {{investment.total_formatted}}. Оплата здійснюється на умовах, погоджених у цій пропозиції.",
  "{{included.list}}": "{{included.list}}",
  "{{excluded.list}}": "{{excluded.list}}",
  "O cliente deverá fornecer materiais, informações, acessos e aprovações. Atrasos podem alterar o cronograma.":
    "Замовник надає матеріали, інформацію, доступи та погодження. Затримки з його боку можуть змінити строки виконання.",
  "Correções diretamente relacionadas ao desenvolvimento serão avaliadas dentro da garantia definida. Novas funcionalidades, alterações de escopo e problemas de terceiros não fazem parte da garantia.":
    "Виправлення, безпосередньо пов'язані з розробкою, розглядаються в межах визначеної гарантії. Нова функціональність, зміни обсягу робіт і проблеми сторонніх сервісів до гарантії не входять.",
  "A proposta possui validade de {{commercial_terms.validity_days}} dias. Alterações posteriores no escopo poderão revisar prazo e investimento.":
    "Строк дії пропозиції: {{commercial_terms.validity_days}} дн. Подальші зміни обсягу робіт можуть вплинути на строки та вартість.",
  "Ao aprovar esta proposta, o cliente declara concordância com escopo, investimento e condições. Cliente: {{client.name}} | Empresa: {{client.company}} | Data: {{approval.date}} | Assinatura: ____________________":
    "Погоджуючи цю пропозицію, замовник підтверджує згоду з обсягом робіт, вартістю та умовами. Замовник: {{client.name}} | Компанія: {{client.company}} | Дата: {{approval.date}} | Підпис: ____________________",
  "{{scope.integrations_list}}.": "{{scope.integrations_list}}.",

  // ─── Site institucional ───
  "O site contemplará: {{scope.pages_list}}.": "Сайт міститиме: {{scope.pages_list}}.",
  "Materiais do cliente: {{scope.content.client_provided_list}}. Conteúdos do fornecedor: {{scope.content.provider_provided_list}}.":
    "Матеріали замовника: {{scope.content.client_provided_list}}. Матеріали виконавця: {{scope.content.provider_provided_list}}.",
  "O projeto será implementado com tecnologia adequada ao escopo e testado antes da publicação.":
    "Проєкт буде реалізовано на технології, що відповідає обсягу робіт, і протестовано перед запуском.",
  "Integrações previstas: {{scope.integrations_list}}.": "Передбачені інтеграції: {{scope.integrations_list}}.",

  // ─── Landing page ───
  "A página será planejada para {{project.objective}}.": "Мета сторінки: {{project.objective}}.",
  "A estrutura conduzirá o visitante até {{project.primary_conversion_action}}.":
    "Структура сторінки підводить відвідувача до цільової дії: {{project.primary_conversion_action}}.",
  "A página poderá contemplar hero, benefícios, prova social, oferta, FAQ e CTA conforme o briefing.":
    "Відповідно до брифу сторінка може містити перший екран, переваги, відгуки та докази довіри, пропозицію, поширені запитання й заклик до дії.",
  "Conteúdo do cliente: {{scope.content.client_provided_list}}. Conteúdo do fornecedor: {{scope.content.provider_provided_list}}.":
    "Матеріали замовника: {{scope.content.client_provided_list}}. Матеріали виконавця: {{scope.content.provider_provided_list}}.",
  "Elementos de conversão: {{scope.features_conversion_list}}.":
    "Елементи конверсії: {{scope.features_conversion_list}}.",
  "Quando previsto, serão configurados recursos de mensuração.":
    "Якщо це передбачено, буде налаштовано засоби аналітики.",

  // ─── E-commerce ───
  "Categorias e páginas: {{scope.pages_list}}.": "Категорії та сторінки: {{scope.pages_list}}.",
  "Campos e recursos de produtos: {{scope.product_catalog_fields}}.":
    "Поля та можливості карток товарів: {{scope.product_catalog_fields}}.",
  "O fluxo contemplará carrinho e checkout conforme a plataforma escolhida.":
    "Кошик і оформлення замовлення працюватимуть відповідно до можливостей обраної платформи.",
  "Meios de pagamento: {{scope.payment_methods}}. Taxas das operadoras são do cliente.":
    "Доступні способи: {{scope.payment_methods}}. Комісії платіжних сервісів сплачує замовник.",
  "Regras: {{scope.shipping_rules}}.": "Умови: {{scope.shipping_rules}}.",
  "A gestão seguirá os recursos da plataforma adotada.":
    "Керування магазином здійснюється засобами обраної платформи.",
  "Serão aplicadas as práticas de segurança disponíveis na tecnologia escolhida.":
    "Буде застосовано засоби безпеки, доступні в обраній технології.",
  "Plataforma, gateway, plugins, frete e serviços externos podem ter custos separados.":
    "Платформа, платіжний сервіс, плагіни, доставка та зовнішні сервіси можуть оплачуватися окремо.",

  // ─── Catálogo imobiliário ───
  "Criar presença digital profissional, facilitar busca e apresentação de imóveis e gerar contatos.":
    "Створити професійну присутність в інтернеті, спростити пошук і показ об'єктів нерухомості та отримувати звернення.",
  "Home, catálogo, imóvel individual, institucional e contato, conforme {{scope.pages_list}}.":
    "Головна, каталог, сторінка об'єкта, сторінка про компанію та контакти. Перелік сторінок: {{scope.pages_list}}.",
  "Cada imóvel poderá apresentar título, código, finalidade, preço, localização, área, quartos, suítes, banheiros, vagas, fotos, descrição e características.":
    "Для кожного об'єкта можна вказати назву, код, призначення, ціну, розташування, площу, кількість кімнат, спалень із власною ванною, санвузлів і паркомісць, фото, опис та характеристики.",
  "Filtros: {{scope.property_filters}}.": "Фільтри: {{scope.property_filters}}.",
  "Cada imóvel poderá ter página própria com galeria, dados, localização e contato.":
    "Кожен об'єкт може мати власну сторінку з галереєю, даними, розташуванням і контактами.",
  "Quando incluído, permitirá cadastrar, editar, publicar e organizar imóveis.":
    "Якщо панель входить до обсягу робіт, у ній можна додавати, редагувати, публікувати та впорядковувати об'єкти.",
  "Quando incluído, o visitante poderá iniciar contato relacionado ao imóvel.":
    "Якщо це входить до обсягу робіт, відвідувач зможе написати щодо конкретного об'єкта.",
  "{{scope.integrations_list}}. Integrações com portais ou CRMs só entram quando expressamente previstas.":
    "{{scope.integrations_list}}. Інтеграції з порталами нерухомості або CRM входять, лише якщо їх прямо зазначено.",
  "Cadastro inicial: {{scope.content.initial_population}}. Dados fornecidos: {{scope.content.client_provided_list}}.":
    "Початкове наповнення: {{scope.content.initial_population}}. Дані, які надає замовник: {{scope.content.client_provided_list}}.",
  "A imobiliária fornecerá dados, fotos, informações comerciais, identidade visual e acessos. A atualização dos dados depende da imobiliária.":
    "Агентство нерухомості надає дані, фото, комерційну інформацію, фірмовий стиль і доступи. За оновлення даних відповідає агентство.",

  // ─── Site profissional ───
  "Apresentar o profissional, serviços, diferenciais e facilitar contato.":
    "Представити фахівця, його послуги та переваги, спростити звернення до нього.",
  "Serão apresentados trajetória, experiência, formação e informações fornecidas.":
    "Буде представлено професійний шлях, досвід, освіту та інші надані відомості.",
  "Serviços/especialidades: {{scope.services_list}}.": "Послуги та спеціалізації: {{scope.services_list}}.",
  "Podem ser apresentados formação, certificações, experiência e diferenciais.":
    "Можна показати освіту, сертифікати, досвід і переваги.",
  "Depoimentos autorizados poderão ser apresentados.":
    "Можна розмістити відгуки, на публікацію яких є згода авторів.",
  "Canais: {{scope.integrations_list}}.": "Канали зв'язку: {{scope.integrations_list}}.",
  "Quando aplicável, endereço, mapa e regiões atendidas.":
    "За потреби: адреса, мапа та регіони обслуговування.",
  "Cliente: {{scope.content.client_provided_list}}. Fornecedor: {{scope.content.provider_provided_list}}.":
    "Замовник надає: {{scope.content.client_provided_list}}. Виконавець готує: {{scope.content.provider_provided_list}}.",

  // ─── Sistema web ───
  "Necessidade: {{project.business_context}}.": "Потреба: {{project.business_context}}.",
  "Funcionalidades: {{scope.features_list}}.": "Функції: {{scope.features_list}}.",
  "Perfis: {{scope.user_roles}}.": "Ролі користувачів: {{scope.user_roles}}.",
  "Fluxos principais: {{scope.workflows}}.": "Основні процеси: {{scope.workflows}}.",
  "Recursos administrativos: {{scope.admin_features}}.": "Можливості адміністратора: {{scope.admin_features}}.",
  "Serão aplicadas práticas compatíveis com a arquitetura escolhida.":
    "Буде застосовано заходи безпеки, що відповідають обраній архітектурі.",
  "A arquitetura será definida conforme os requisitos aprovados.":
    "Архітектуру буде визначено відповідно до погоджених вимог.",
  "Serão testadas funcionalidades, fluxos e integrações incluídas.":
    "Буде протестовано функції, процеси та інтеграції, що входять до обсягу робіт.",
  "A publicação ocorrerá no ambiente definido, com infraestrutura disponível.":
    "Запуск відбудеться у визначеному середовищі за наявності готової інфраструктури.",

  // ─── Automação ───
  "A automação tratará {{project.business_context}}.": "Завдання автоматизації: {{project.business_context}}.",
  "Fluxo principal: {{scope.workflow}}.": "Основний процес: {{scope.workflow}}.",
  "{{scope.triggers}}.": "{{scope.triggers}}.",
  "{{scope.actions}}.": "{{scope.actions}}.",
  "Serão considerados os cenários identificados no briefing.": "Буде враховано сценарії, визначені в брифі.",
  "Quando previsto, haverá acompanhamento das execuções.":
    "Якщо це передбачено, виконання процесів відстежуватиметься.",
  "A automação será testada nos cenários definidos.": "Автоматизацію буде протестовано на визначених сценаріях.",
  "Manutenção contínua e alterações futuras serão contratadas separadamente salvo indicação expressa.":
    "Постійний супровід і подальші зміни замовляються окремо, якщо прямо не зазначено інше.",
  "APIs, plataformas e serviços externos podem ter limites e custos próprios.":
    "API, платформи та зовнішні сервіси можуть мати власні обмеження й тарифи.",

  // ─── Projeto personalizado ───
  "Contexto: {{project.business_context}}.": "Вихідна ситуація: {{project.business_context}}.",
  "A solução proposta consiste em {{project.description}}.": "Запропоноване рішення: {{project.description}}.",
  "{{scope.features_list}}.": "{{scope.features_list}}.",
  "O escopo técnico contempla os componentes necessários para entregar as funcionalidades aprovadas.":
    "Технічна частина охоплює компоненти, потрібні для реалізації погоджених функцій.",
  "{{scope.assumptions}}.": "{{scope.assumptions}}.",
  "{{excluded.list}}.": "{{excluded.list}}.",
  "Materiais do cliente: {{scope.content.client_provided_list}}.":
    "Матеріали замовника: {{scope.content.client_provided_list}}.",
  "Serão realizados testes compatíveis com o escopo.": "Буде проведено тестування відповідно до обсягу робіт.",
});
