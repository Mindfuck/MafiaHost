import { tr } from './i18n'
export function TunnelGuide({ port = 3000 }: { port?: number }) {
  return (
    <div className="tunnel-guide">
      <p>
        {tr(
          'Для постійної адреси потрібні власний зареєстрований домен і доступ до його налаштувань. У прикладі домен — ',
        )}
        <code>example.org</code>
        {tr(', адреса гри — ')}
        <code>game.example.org</code>
        {tr(
          '. Замініть їх своїми. Залиште гру запущеною, а панель Cloudflare відкрийте в іншій вкладці. Для разової гри достатньо автоматичної адреси ',
        )}
        <code>trycloudflare.com</code>.
      </p>
      <h4>{tr('1. Підключіть домен')}</h4>
      <ol>
        <li>
          {tr('Увійдіть у')}{' '}
          <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">
            {tr('панель Cloudflare')}
          </a>{' '}
          {tr('і виберіть обліковий запис → ')}
          <strong>Domains</strong>
          {tr('. Якщо біля домену вже є')} <strong>Active</strong>
          {tr(
            ', перейдіть до кроку «З’єднайте тунель із грою». Для домену, купленого в Cloudflare, сервери імен уже налаштовані.',
          )}
        </li>
        <li>
          {tr(
            'Якщо домен куплено в іншого реєстратора, відкрийте там керування DNS. Збережіть копію записів і назви поточних серверів імен. Зміни стосуються всього домену, зокрема сайту й пошти. Переносити реєстрацію не потрібно.',
          )}
        </li>
        <li>
          {tr('У Cloudflare натисніть ')}
          <strong>Onboard a domain</strong>
          {tr('. Введіть ')}
          <code>example.org</code>
          {tr(' без протоколу, піддомену й шляху. Виберіть автоматичний пошук DNS-записів →')}{' '}
          <strong>Continue</strong>
          {tr(' → тариф, наприклад ')}
          <strong>Free</strong>.
        </li>
        <li>
          {tr(
            'Звірте знайдені записи з копією. Додайте пропущені A, AAAA, CNAME, MX і TXT. Для адрес поштових серверів виберіть ',
          )}
          <strong>DNS only</strong>
          {tr('. Перевірте сайт, www і записи підтвердження пошти. Залиште ім’я ')}
          <code>game</code>
          {tr(' вільним для тунелю.')}
        </li>
        <li>
          {tr(
            'Перейдіть до активації й скопіюйте обидва призначені Cloudflare сервери імен. Якщо для домену ввімкнено DNSSEC, вимкніть його в реєстратора й дочекайтеся видалення старого запису DS до зміни серверів імен.',
          )}
        </li>
        <li>
          {tr('У реєстратора знайдіть ')}
          <strong>Nameservers</strong>
          {tr(
            ' або «Сервери імен», виберіть власні сервери, замініть старий список двома отриманими адресами та збережіть. Додавати їх як окремі записи в таблиці DNS не потрібно.',
          )}
        </li>
        <li>
          {tr('Поверніться до Cloudflare, запустіть перевірку серверів імен і дочекайтеся')}{' '}
          <strong>Active</strong>
          {tr('. Поки статус ')}
          <strong>Pending</strong>
          {tr(
            ', реєстратор ще може обробляти зміни. Перевірте сайт і пошту. Якщо використовували DNSSEC, увімкніть його заново в Cloudflare та передайте нові дані DS реєстратору за інструкцією панелі.',
          )}
        </li>
      </ol>
      <p>
        {tr('Документація Cloudflare про')}{' '}
        <a
          href="https://developers.cloudflare.com/fundamentals/manage-domains/add-site/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('підключення домену')}
        </a>{' '}
        {tr('і')}{' '}
        <a
          href="https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('зміну серверів імен')}
        </a>
        .
      </p>
      <h4>{tr('2. З’єднайте тунель із грою')}</h4>
      <ol>
        <li>
          {tr('У тому самому обліковому записі Cloudflare відкрийте')}{' '}
          <strong>Networking → Tunnels → Create a tunnel</strong>
          {tr('. Назвіть тунель, наприклад')} <code>mafia-home</code>
          {tr(', і натисніть ')}
          <strong>Create Tunnel</strong>
          {tr('. Якщо тунель для гри вже є, відкрийте його.')}
        </li>
        <li>
          {tr('Відкрийте ')}
          <strong>Overview → Tunnel token</strong>
          {tr(
            ' і скопіюйте токен. Якщо на екрані встановлення показано лише команду, виберіть свою ОС й скопіюйте тільки довгий рядок після',
          )}{' '}
          <code>--token</code>
          {tr(' або ')}
          <code>service install</code>
          {tr(' без лапок. Він зазвичай починається з')} <code>eyJ</code>
          {tr('. Команду запускати не потрібно, бо гра вже містить cloudflared.')}
        </li>
        <li>
          {tr('У локальному майстрі відкрийте ')}
          <strong>{tr('Система → Власний домен і TURN')}</strong>
          {tr('. У поле «Домен Cloudflare» введіть ')}
          <code>game.example.org</code>
          {tr(' без ')}
          <code>https://</code>
          {tr(
            ', порту й шляху. У «Токен тунелю» вставте скопійований рядок. Це секрет доступу до тунелю. Не надсилайте його гостям і не публікуйте у GitHub. Поля TURN без окремого сервісу залиште порожніми.',
          )}
        </li>
        <li>
          {tr('Натисніть ')}
          <strong>{tr('Зберегти та перевірити')}</strong>
          {tr(
            ' один раз. Майстер запустить тунель. Поверніться в Cloudflare, дочекайтеся підключення і натисніть ',
          )}
          <strong>Continue</strong>
          {tr(', якщо є така кнопка. Статус ')}
          <strong>Healthy</strong>
          {tr(
            ' означає, що тунель підключено. До додавання маршруту перевірка HTTPS у грі ще може очікувати.',
          )}
        </li>
      </ol>
      <p>
        {tr('Документація Cloudflare про')}{' '}
        <a
          href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('створення тунелю')}
        </a>{' '}
        {tr('і')}{' '}
        <a
          href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/remote-tunnel-permissions/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('токен тунелю')}
        </a>
        .
      </p>
      <h4>{tr('3. Направте адресу на локальний сервер')}</h4>
      <ol>
        <li>
          {tr('У Cloudflare виберіть свій тунель → ')}
          <strong>Routes → Add route → Published application</strong>
          {tr('. Для вже створеного маршруту відкрийте редагування.')}
        </li>
        <li>
          {tr('У ')}
          <strong>Subdomain</strong>
          {tr(' впишіть ')}
          <code>game</code>
          {tr(', у ')}
          <strong>Domain</strong>
          {tr(' виберіть')} <code>example.org</code>, <strong>Path</strong>
          {tr(' залиште порожнім. Повна адреса має збігатися з полем «Домен Cloudflare».')}
        </li>
        <li>
          {tr('У ')}
          <strong>Service URL</strong>
          {tr(' вкажіть ')}
          <code>http://127.0.0.1:{port}</code>
          {tr('. Якщо форма має два поля, виберіть тип ')}
          <strong>HTTP</strong>
          {tr(' і впишіть ')}
          <code>127.0.0.1:{port}</code>
          {tr(' у поле URL. Використайте порт відкритого майстра. Не додавайте ')}
          <code>/setup</code>
          {tr(' чи ')}
          <code>/play</code>
          {tr('. Ззовні адреса працюватиме через HTTPS.')}
        </li>
        <li>
          {tr('Натисніть ')}
          <strong>Add route</strong>
          {tr(
            ' або збережіть зміни. Cloudflare створить DNS-запис маршруту. Якщо ім’я вже зайняте, виберіть інший вільний піддомен та виправте його також у майстрі. Не видаляйте записи чинного сайту.',
          )}
        </li>
        <li>
          {tr(
            'У майстрі дочекайтеся зеленого статусу «Публічний HTTPS-тунель». Перевірка повторюється автоматично. Можна натиснути ',
          )}
          <strong>{tr('Перевірити ще раз')}</strong>
          {tr('. Коли всі служби готові, натисніть ')}
          <strong>{tr('Далі')}</strong>
          {tr(
            ', створіть кімнату й перевірте гостьове посилання з іншого пристрою. Гостям надсилайте лише посилання гравця.',
          )}
        </li>
      </ol>
      <h4>{tr('Якщо адреса не працює')}</h4>
      <ul>
        <li>
          <strong>{tr('1033 або Inactive')}</strong>
          {tr(
            '. Перевірте, чи запущена гра, чи токен належить вибраному тунелю і чи мережа дозволяє вихідні з’єднання cloudflared через порт 7844.',
          )}
        </li>
        <li>
          <strong>502</strong>
          {tr(
            '. Звірте HTTP і порт у маршруті з адресою майстра. Після перезапуску порт може змінитися. Відкрийте локальний майстер, щоб перевірити роботу сервера.',
          )}
        </li>
        <li>
          <strong>{tr('Healthy, але HTTPS ще не готовий')}</strong>
          {tr(
            '. Перевірте статус домену, маршрут, DNS і сертифікат. Дочекайтеся оновлення DNS. Для сторінок, які відкриваються без звуку чи відео, окремо перевірте LiveKit і TURN.',
          )}
        </li>
        <li>
          <strong>{tr('Повернутися до тимчасової адреси')}</strong>
          {tr(
            '. Кнопка «Випадковий HTTPS-лінк» запускає тимчасовий тунель до перезапуску. Щоб зберегти цей режим, очистьте поля домену й токена та натисніть «Зберегти та перевірити». Адреса зміниться, тож оновіть запрошення.',
          )}
        </li>
      </ul>
      <p>
        {tr('Докладніше про')}{' '}
        <a
          href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/troubleshoot-tunnels/common-errors/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('помилки тунелю')}
        </a>
        .
      </p>
    </div>
  )
}
