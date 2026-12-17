# PersonalAnalytics - Privacy-protecting, open-source Self-Monitoring Software

![PersonalAnalytics: Understand how you spend your time. Personalized insights into your work habits, free, open-source and privacy-first time tracking for Windows and macOS.](./documentation/images/og-preview.png)


PersonalAnalytics is a self-monitoring software developed by the [Human Aspects of Software Engineering Lab](https://hasel.dev) of [the University of Zurich](https://www.uzh.ch) to non-intrusively collect computer interaction data and user's self-reports, store it locally on the user's machine, and allow users to voluntarily share a user-defined and potentially obfuscated subset of the data with researchers for scientific purposes.

The monitoring component captures computer interaction data including user input and app & website usage data. Every now and then, a self-reflection question asks the user a question, e.g. about the current stress level or perceived productivity. Since all data is stored locally only (and _not_ automatically uploaded to a server to avoid privacy concerns), a data export component helps the user to decide which data to share and allows it to be obfuscated, before securely sharing it with researchers. A daily and monthly [retrospection](https://www.andre-meyer.ch/CSCW18) visualizes the automatically collected and manually reported data to help users learn more about how they spend their time, their work habits and how it impacts productivity and time well spent. This software is open source, can be adapted and re-used for researchers' own scientific studies.

Anyone is welcome to contribute to PersonalAnalytics by extending it with new trackers or improving existing ones. Feel free to use PersonalAnalytics to get insights into your own work habits, or use it for research studies. In case you re-use PersonalAnalytics, ensure to provide proper [attribution as described here](./documentation/RESEARCH.md).

> [!TIP]
> 🌟 **Featured project:** PersonalAnalytics was highlighted in the GitHub Academic Maintainer Spotlight. [Read the interview →](https://maintainermonth.github.com/academia/personal-analytics-maintainer-spotlight)

## 🧑‍💻 Installation & Usage as a User

[![Downloads](https://img.shields.io/github/downloads/HASEL-UZH/PersonalAnalytics/total)](https://github.com/HASEL-UZH/PersonalAnalytics/releases)
[![Release](https://img.shields.io/github/v/release/HASEL-UZH/PersonalAnalytics)](https://github.com/HASEL-UZH/PersonalAnalytics/releases/latest)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue)

Anyone may install PersonalAnalytics on their Windows or macOS device to non-intrusively collect computer interaction data, and analyze their activity, time spent and work habits for themselves. The daily and monthly retrospection visualize the collected and self-reported data to make it easy to gain insights.

<table>
  <tr>
    <th>Daily Retrospection</th>
    <th>Monthly Retrospection</th>
  </tr>
  <tr>
    <td valign="top"><a href="./documentation/images/retrospection_daily.png"><img src="./documentation/images/retrospection_daily.png" alt="Daily retrospection of PersonalAnalytics" width="400"></a></td>
    <td valign="top"><a href="./documentation/images/retrospection_monthly.png"><img src="./documentation/images/retrospection_monthly.png" alt="Monthly retrospection of PersonalAnalytics" width="400"></a></td>
  </tr>
</table>

Learn more about how to [install and use PersonalAnalytics](./documentation/INSTALLATION.md).

## 👩‍🔬 Customization & Usage as a Researcher
[![Build and Publish PersonalAnalytics](https://github.com/HASEL-UZH/PersonalAnalytics/actions/workflows/build.yml/badge.svg)](https://github.com/HASEL-UZH/PersonalAnalytics/actions/workflows/build.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](https://github.com/HASEL-UZH/PersonalAnalytics/blob/dev/documentation/RESEARCH.md#contributions-guide)
[![Stars](https://img.shields.io/github/stars/HASEL-UZH/PersonalAnalytics)](https://github.com/HASEL-UZH/PersonalAnalytics/stargazers)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white)
[![Paper](https://img.shields.io/badge/Paper-10.1145%2F3134714-blue)](https://doi.org/10.1145/3134714)

This project was created by and for researchers who want to ask study participants to run PersonalAnalytics on their device to non-intrusively collect **computer interaction data** in a privacy-protected way. As often times, having access to only automatically collected data is often not sufficient, PersonalAnalytics also offers an **experience sampling component**, which allows researchers to ask users to reflect and self-report on one or several questions (e.g. Have I been productive? Am I stressed right now?) at customizable times and using Likert-scales. In addition, a **daily survey component** allows researchers to define morning and/or evening questionnaires triggered relative to participants' work hours. As all collected data is only stored locally on participants' computers, there is an **export component**, guiding the participant through sharing and potentially obfuscating the captured data, before sharing it with the researchers through their data transfer service of choice. Most settings are configurable in the [study-config]([url](https://github.com/HASEL-UZH/PersonalAnalytics/blob/feature/electron/src/electron/shared/study.config.ts)), everything else can be customized in code.

Learn more about how to use [PersonalAnalytics for your research project](./documentation/RESEARCH.md).

## 📖 Further Information
- [Project Website](https://www.hasel.dev/DATA/personalanalytics.html)
- [Installation & Usage for End Users](./documentation/INSTALLATION.md)
- [Customization & Usage for Researchers](./documentation/RESEARCH.md)
- [Reporting an issue or bug](https://github.com/HASEL-UZH/PersonalAnalytics/issues)
- [Data Collection & Privacy Policy](./documentation/PRIVACY.md)
- [Contributions](./documentation/RESEARCH.md#contributions-guide)
- [Interview discussing the project](https://maintainermonth.github.com/academia/personal-analytics-maintainer-spotlight)
- Questions? Contact [Dr. André Meyer](mailto:ameyer@ifi.uzh.ch)

## 🙂 Main Contributors and People Involved
This work is carried by the following main contributors: 
- [Dr. André Meyer](https://www.andre-meyer.ch) (University of Zurich, main contributor to the project)
- [Prof. Dr. Thomas Fritz](http://www.ifi.uzh.ch/en/seal/people/fritz.html) (University of Zurich)
- [Grigor Dochev](https://github.com/grigor-dochev) (contributor)
- [Roy Rutishauser](https://github.com/royru) (contributor)


## 📨 Contact
- You may contact André Meyer (ameyer@ifi.uzh.ch) in case of questions on the project.
- Do not attempt contact in case of questions on a specific study in which you are participating. If you encounter technical issues, create an [issue](https://github.com/HASEL-UZH/PersonalAnalytics/issues), so that the community may offer help.


## ↪️ Dependencies
This project uses [PA.WindowsActivityTracker](https://github.com/HASEL-UZH/PA.WindowsActivityTracker) and [PA.UserInputTracker](https://github.com/HASEL-UZH/PA.UserInputTracker/) as its main data trackers.
For the full list of dependencies, consider [package.json](./src/electron/package.json).
