FROM odoo:19.0
USER root
RUN pip3 install --no-cache-dir --break-system-packages openupgradelib
COPY addons /mnt/extra-addons
COPY server SOURCES.md LICENSE /opt/suite/
USER odoo
ENTRYPOINT ["/opt/suite/start.sh"]
